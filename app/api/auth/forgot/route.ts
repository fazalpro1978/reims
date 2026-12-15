import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendMail, esc } from '@/lib/inquiryNotify';
import { appUrl } from '@/lib/appUrl';

export const dynamic = 'force-dynamic';

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// One reset email per address per minute, so the form cannot be used to flood someone's inbox (per-IP limits live in middleware).
const lastSent = new Map<string, number>();

/**
 * POST /api/auth/forgot  { email }
 * Password reset sent through Resend (the app's own mailer) instead of Supabase's built-in mailer, so delivery is
 * the same, checked path as every other REIMS email. The link opens /reset-password on this app's own domain.
 * Unknown, inactive or unapproved addresses get the same "sent" answer, so the form cannot be used to find out who has an account.
 */
export async function POST(req: NextRequest) {
  const { email } = await req.json().catch(() => ({})) as { email?: string };
  const addr = (email ?? '').trim().toLowerCase();
  if (!addr || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }

  const { data: profile } = await admin.from('profiles').select('full_name, is_active, registration_status').ilike('email', addr).maybeSingle();
  if (!profile || !profile.is_active || (profile.registration_status && profile.registration_status !== 'approved')) {
    return NextResponse.json({ ok: true });
  }

  const now = Date.now();
  if (now - (lastSent.get(addr) ?? 0) < 60_000) return NextResponse.json({ ok: true });
  lastSent.set(addr, now);

  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: addr });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error('[forgot] could not create reset link for', addr, error?.message);
    return NextResponse.json({ error: 'We could not create a reset link. Please contact your administrator.' }, { status: 502 });
  }

  const link = `${appUrl()}/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;
  const mail = await sendMail(addr, 'Reset your REIMS password', `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#222;">
  <p style="font-size:15px;">Hello ${esc(profile.full_name ?? '')},</p>
  <p style="font-size:14px;line-height:1.6;">We received a request to reset the password for your Vanguard REOS account. Use the button below to choose a new one. The link works once and expires after a short time.</p>
  <p style="margin:24px 0;"><a href="${link}" style="background:#c9a84c;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px;display:inline-block;">Reset password</a></p>
  <p style="font-size:12px;color:#777;line-height:1.6;">If you did not ask for this, you can ignore this email — your password stays the same.<br/>Button not working? Paste this address into your browser:<br/><span style="word-break:break-all;">${esc(link)}</span></p>
  <p style="font-size:11px;color:#aaa;margin-top:24px;">REIMS · Vanguard Real Estate Operations System</p>
</div>`);
  if (!mail.ok) {
    console.error('[forgot] email to', addr, 'failed:', mail.reason);
    lastSent.delete(addr);
    return NextResponse.json({ error: 'We could not send the reset email. Please try again or contact your administrator.' }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
