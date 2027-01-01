import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import fs from 'fs';
import path from 'path';
import { exhubIntroHtml, EXHUB_SUBJECT } from '@/lib/exhubAnnouncement';

export const dynamic = 'force-dynamic';

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function superuser(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return null;
  const { data: p } = await admin.from('profiles').select('role,is_active,full_name,email').eq('id', user.id).single();
  return p?.is_active && p.role === 'superuser' ? { name: (p.full_name as string) ?? '', email: p.email as string } : null;
}

const firstName = (full?: string | null) => (full ?? '').trim().split(/\s+/)[0] || 'there';

/**
 * POST /api/admin/users/announce-exhub { mode: 'test' | 'all', confirm?: true }
 * Superuser only. 'test' sends the real email to the caller only. 'all' sends each active, approved REIMS user their own
 * copy (nobody sees other addresses) and needs confirm:true. Results are reported per address; nothing is swallowed.
 */
export async function POST(req: NextRequest) {
  const me = await superuser(req);
  if (!me) return NextResponse.json({ error: 'Forbidden — Superuser only' }, { status: 403 });
  const { mode, confirm } = await req.json().catch(() => ({})) as { mode?: string; confirm?: boolean };
  if (mode !== 'test' && mode !== 'all') return NextResponse.json({ error: 'mode must be test or all' }, { status: 400 });
  if (mode === 'all' && confirm !== true) return NextResponse.json({ error: 'Confirmation required' }, { status: 400 });
  if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: 'Email is not configured' }, { status: 503 });

  let targets: { email: string; name: string }[];
  if (mode === 'test') {
    targets = [{ email: me.email, name: firstName(me.name) }];
  } else {
    const { data, error } = await admin.from('profiles').select('email, full_name, platforms, registration_status').eq('is_active', true);
    if (error) return NextResponse.json({ error: 'Could not load users' }, { status: 500 });
    targets = (data ?? [])
      .filter((p: { email: string | null; platforms: string[] | null; registration_status: string | null }) =>
        p.email && (p.platforms ?? []).includes('reims') && (!p.registration_status || p.registration_status === 'approved'))
      .map((p: { email: string; full_name: string | null }) => ({ email: p.email, name: firstName(p.full_name) }));
  }

  const logo = fs.readFileSync(path.join(process.cwd(), 'public/brand/logo-email.png'));
  const banner = fs.readFileSync(path.join(process.cwd(), 'public/brand/propertyscape_banner.jpg'));
  const resend = new Resend(process.env.RESEND_API_KEY);
  const from = `Vanguard REOS <${process.env.RESEND_FROM ?? 'noreply@privegroupre.com'}>`;

  const results: { email: string; ok: boolean; reason?: string }[] = [];
  for (const t of targets) {
    try {
      const r = await resend.emails.send({
        from, to: [t.email], subject: mode === 'test' ? `[Test] ${EXHUB_SUBJECT}` : EXHUB_SUBJECT,
        attachments: [
          { filename: 'logo.png', content: logo, contentType: 'image/png', contentId: 'exhub-logo' },
          { filename: 'ps-banner.jpg', content: banner, contentType: 'image/jpeg', contentId: 'exhub-banner' },
        ],
        html: exhubIntroHtml(t.name),
      });
      results.push(r.error ? { email: t.email, ok: false, reason: r.error.message } : { email: t.email, ok: true });
      if (r.error) console.error('[exhub-announce] failed for a recipient:', r.error.message);
    } catch (e) {
      results.push({ email: t.email, ok: false, reason: e instanceof Error ? e.message : 'send failed' });
    }
    await sleep(600);   // stay under the mail provider's per-second limit
  }
  const sent = results.filter(r => r.ok).length;
  return NextResponse.json({ mode, total: results.length, sent, failed: results.length - sent, results });
}
