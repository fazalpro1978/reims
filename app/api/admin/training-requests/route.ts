import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/serverAuth';
import { sendMail } from '@/lib/inquiryNotify';

export const dynamic = 'force-dynamic';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** GET (superuser): open requests first, then the most recent decisions. */
export async function GET(req: NextRequest) {
  const a = await requireAuth(req, ['superuser']);
  if (!a.ok) return a.response;
  const { data, error } = await admin.from('training_access_requests')
    .select('id,user_email,user_name,status,requested_at,decided_by_name,decided_at,used_at')
    .order('requested_at', { ascending: false }).limit(30);
  if (error) return NextResponse.json({ error: 'Could not load requests' }, { status: 500 });
  return NextResponse.json({ requests: data ?? [] });
}

/** PATCH (superuser) { id, decision: 'approve' | 'deny' }: only a pending request can be decided. */
export async function PATCH(req: NextRequest) {
  const a = await requireAuth(req, ['superuser']);
  if (!a.ok) return a.response;
  const { id, decision } = await req.json().catch(() => ({})) as { id?: string; decision?: string };
  if (!id || (decision !== 'approve' && decision !== 'deny')) return NextResponse.json({ error: 'id and decision required' }, { status: 400 });

  const { data, error } = await admin.from('training_access_requests')
    .update({ status: decision === 'approve' ? 'approved' : 'denied', decided_by: a.auth.uid, decided_by_name: a.auth.fullName, decided_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'pending').select('user_email,user_name');
  if (error) return NextResponse.json({ error: 'Could not save the decision' }, { status: 500 });
  if (!data || data.length === 0) return NextResponse.json({ error: 'That request is no longer pending' }, { status: 409 });

  try {
    const r = data[0] as { user_email: string | null; user_name: string | null };
    if (r.user_email) {
      const html = decision === 'approve'
        ? `<p>Hello ${esc(r.user_name ?? '')},</p><p>Your request for the REIMS Training Manual (PDF) was approved. Open EX Hub (the question-mark icon), choose FAQ, and click Download training manual. The approval allows one download.</p>`
        : `<p>Hello ${esc(r.user_name ?? '')},</p><p>Your request for the REIMS Training Manual (PDF) was not approved at this time. Please speak to a superuser if you need it.</p>`;
      await sendMail(r.user_email, decision === 'approve' ? 'Training manual request approved' : 'Training manual request update', html);
    }
  } catch { /* ignore */ }
  return NextResponse.json({ ok: true });
}
