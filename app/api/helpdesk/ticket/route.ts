import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'crypto';
import { sanitizeHelpdeskText, sanitizeRoute } from '@/lib/helpdeskSanitize';
import { matchRunbook } from '@/lib/helpdeskRunbook';
import { sendMail, esc } from '@/lib/inquiryNotify';

export const dynamic = 'force-dynamic';

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const HOURLY_CAP = 30;            // all tickets, all visitors: keeps a flood from becoming a mail storm
const MAX_IMAGES = 3, MAX_IMAGE_BYTES = 1_500_000, MAX_TOTAL_BYTES = 3_800_000;
const DEDUPE_MINUTES = 10;        // the same sanitised text inside this window returns the existing ticket

/** Admin and Superuser recipients: HELPDESK_RECIPIENTS (comma list) if set, otherwise every active administrator and superuser. */
async function recipients(): Promise<string[]> {
  const fromEnv = (process.env.HELPDESK_RECIPIENTS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (fromEnv.length) return fromEnv;
  const { data } = await admin.from('profiles').select('email').in('role', ['superuser', 'administrator']).eq('is_active', true);
  return Array.from(new Set((data ?? []).map((p: { email: string }) => p.email).filter(Boolean)));
}

/**
 * POST /api/helpdesk/ticket { errorText, route? }
 * Public (the login page has no session). Creates a ticket from sanitised text and emails Admins/Superusers via Resend.
 * Never executes anything from the pasted text; it is stored and displayed as plain text only.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { errorText?: unknown; route?: unknown; contact?: unknown; images?: unknown };
  if (typeof body.errorText !== 'string' || body.errorText.trim().length < 10) {
    return NextResponse.json({ error: 'Paste the error text (at least 10 characters).' }, { status: 400 });
  }
  // Screenshots: signed-in users only. The browser re-encodes every image to JPEG; the server accepts nothing else
  // (checked from the file's own first bytes, not its name or claimed type) and keeps no original filename.
  const imgs: Buffer[] = [];
  if (Array.isArray(body.images) && body.images.length) {
    const tok = req.headers.get('authorization')?.replace('Bearer ', '');
    const who = tok ? (await admin.auth.getUser(tok)).data.user : null;
    if (!who) return NextResponse.json({ error: 'Sign in to attach screenshots.' }, { status: 401 });
    if (body.images.length > MAX_IMAGES) return NextResponse.json({ error: `Attach at most ${MAX_IMAGES} screenshots.` }, { status: 400 });
    let total = 0;
    for (const item of body.images) {
      const b64 = typeof item === 'string' ? item.replace(/^data:image\/jpeg;base64,/, '') : '';
      const buf = b64 && /^[A-Za-z0-9+/=]+$/.test(b64) ? Buffer.from(b64, 'base64') : Buffer.alloc(0);
      const isJpeg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
      total += buf.length;
      if (!isJpeg || buf.length > MAX_IMAGE_BYTES || total > MAX_TOTAL_BYTES) {
        return NextResponse.json({ error: 'A screenshot was not accepted. Use PNG, JPEG or WebP images that are not too large.' }, { status: 400 });
      }
      imgs.push(buf);
    }
  }

  const text = sanitizeHelpdeskText(body.errorText.slice(0, 8000));
  if (text.length < 5) return NextResponse.json({ error: 'Nothing usable was left after removing sensitive details.' }, { status: 400 });
  const route = sanitizeRoute(body.route);
  const ua = (req.headers.get('user-agent') ?? '').replace(/[\u0000-\u001F]/g, '').slice(0, 200);
  const suggestions = matchRunbook(text);
  // Optional contact the reporter chose to give so an admin can reply. Kept out of the error text and the dedupe hash; plain text only.
  let contact = typeof body.contact === 'string' ? body.contact.replace(/[\u0000-\u001F<>]/g, ' ').trim().slice(0, 120) : '';
  let contactDefaulted = false;

  // Non-secret session metadata. A valid bearer token (if one is sent) only contributes the role, never the identity.
  const meta: Record<string, unknown> = { source: route === '/login' ? 'login-widget' : 'widget', authenticated: false };
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (token) {
    const { data: { user } } = await admin.auth.getUser(token);
    if (user) {
      const { data: p } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle();
      meta.authenticated = true; meta.role = p?.role ?? null;
      // No contact typed: default to the signed-in user's own account email so an admin can reply.
      if (!contact && user.email) { contact = user.email; contactDefaulted = true; }
    }
  }

  const hash = createHash('sha256').update(text).digest('hex');
  const since = new Date(Date.now() - DEDUPE_MINUTES * 60_000).toISOString();
  const { data: dup } = await admin.from('helpdesk_tickets').select('ticket_no').eq('text_hash', hash).gte('created_at', since).limit(1).maybeSingle();
  if (dup?.ticket_no) return NextResponse.json({ ticketNo: dup.ticket_no, duplicate: true, emailed: 0, suggestions });

  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await admin.from('helpdesk_tickets').select('id', { count: 'exact', head: true }).gte('created_at', hourAgo);
  if ((count ?? 0) >= HOURLY_CAP) {
    return NextResponse.json({ error: 'Too many tickets right now. Please try again in a little while, or contact your administrator.' }, { status: 429 });
  }

  const { data: ticket, error } = await admin.from('helpdesk_tickets')
    .insert({ error_text: text, text_hash: hash, route, reporter_contact: contact || null, user_agent: ua || null, session_meta: meta })
    .select('id, ticket_no, created_at').single();
  if (error || !ticket) {
    console.error('[helpdesk] ticket insert failed:', error?.message);
    const notSetUp = /relation .*helpdesk_tickets|does not exist|schema cache/i.test(error?.message ?? '');
    return NextResponse.json({ error: notSetUp ? 'Helpdesk is not set up yet. Please contact your administrator.' : 'Could not create the ticket. Please try again.' }, { status: notSetUp ? 503 : 500 });
  }

  // Store screenshots (private bucket, random names). A failed upload never blocks the ticket; it is reported.
  const stored: { path: string; bytes: number }[] = [];
  let imagesFailed = 0;
  for (const buf of imgs) {
    const path = `${ticket.ticket_no}/${randomUUID()}.jpg`;
    const up = await admin.storage.from('helpdesk-attachments').upload(path, buf, { contentType: 'image/jpeg', upsert: false });
    if (up.error) { imagesFailed++; console.error('[helpdesk] screenshot upload failed:', up.error.message); } else stored.push({ path, bytes: buf.length });
  }
  if (stored.length) await admin.from('helpdesk_tickets').update({ attachments: stored }).eq('id', ticket.id);
  const mailFiles = imgs.map((content, i) => ({ filename: `${ticket.ticket_no}-screenshot-${i + 1}.jpg`, content }));

  // Email Admins and Superusers. Failures are counted and reported, never swallowed; the ticket exists either way.
  const to = await recipients();
  let sent = 0;
  const subject = `[REIMS Helpdesk] ${ticket.ticket_no}${route ? ` · ${route}` : ''}`;
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;color:#222;">
  <p style="font-size:15px;margin:0 0 4px;"><b>${esc(ticket.ticket_no)}</b> — new Helpdesk ticket</p>
  <p style="font-size:12px;color:#777;margin:0 0 14px;">${esc(new Date(ticket.created_at).toUTCString())} · route ${esc(route ?? 'unknown')} · ${meta.authenticated ? `signed in (${esc(String(meta.role ?? 'unknown role'))})` : 'not signed in'}</p>
  <pre style="white-space:pre-wrap;word-break:break-word;background:#f6f4ee;border:1px solid #e5e0d0;border-radius:8px;padding:12px;font-size:12px;">${esc(text)}</pre>
  ${suggestions.length ? `<p style="font-size:12px;color:#555;"><b>Known fixes matched:</b> ${suggestions.map(s => esc(s.title)).join('; ')}</p>` : ''}
  <p style="font-size:12px;color:#222;margin:0 0 8px;"><b>Reporter contact:</b> ${contact ? esc(contact) : 'not given'}${contactDefaulted ? ' (signed-in account)' : ''}</p>
  ${imgs.length ? `<p style="font-size:12px;color:#222;margin:0 0 8px;"><b>Screenshots:</b> ${imgs.length} attached. They may show personal or business details; handle accordingly.</p>` : ''}
  <p style="font-size:11px;color:#999;">Browser: ${esc(ua || 'unknown')}<br/>Sensitive details were removed automatically. Reply to the reporter quoting ${esc(ticket.ticket_no)}.</p>
</div>`;
  for (const addr of to) {
    const r = await sendMail(addr, subject, html, mailFiles);
    if (r.ok) sent++; else console.error('[helpdesk] email to a recipient failed:', r.reason);
  }
  await admin.from('helpdesk_tickets').update({ emailed_to: sent }).eq('id', ticket.id);

  return NextResponse.json({ ticketNo: ticket.ticket_no, duplicate: false, emailed: sent, emailFailed: to.length - sent, attached: stored.length, imagesFailed, suggestions }, { status: 201 });
}
