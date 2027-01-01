import type { SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';

/** In-app (bell) notification. Returns false instead of throwing so callers can report it. */
export async function bellNotify(
  admin: SupabaseClient,
  n: { email: string; type: 'card_assigned' | 'mention' | 'follow_up'; title: string; body: string; inquiry_id: string; comment_id?: string | null },
): Promise<boolean> {
  try {
    const row = { type: n.type, title: n.title, body: n.body, inquiry_id: n.inquiry_id, target_user_email: n.email };
    // comment_id needs its migration; until it is run, fall back to a notification without the exact-comment link.
    if (n.comment_id) {
      const withComment = await admin.from('notifications').insert({ ...row, comment_id: n.comment_id });
      if (!withComment.error) return true;
    }
    const { error } = await admin.from('notifications').insert(row);
    if (!error) return true;
    // 'mention' needs its migration; until it is run, deliver as a regular assignment-style bell item.
    if (n.type === 'mention') {
      const retry = await admin.from('notifications').insert({ ...row, type: 'card_assigned' });
      return !retry.error;
    }
    return false;
  } catch { return false; }
}

/** Email via Resend. Resend reports failures in the result (it does not throw), so check it. */
export async function sendMail(to: string, subject: string, html: string, attachments?: { filename: string; content: Buffer }[]): Promise<{ ok: boolean; reason?: string }> {
  if (!process.env.RESEND_API_KEY) return { ok: false, reason: 'email is not configured' };
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const r = await resend.emails.send({ from: `Vanguard REOS <${process.env.RESEND_FROM ?? 'noreply@privegroupre.com'}>`, to: [to], subject, html, ...(attachments?.length ? { attachments } : {}) });
    return r.error ? { ok: false, reason: r.error.message } : { ok: true };
  } catch (e) { return { ok: false, reason: e instanceof Error ? e.message : 'send failed' }; }
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
