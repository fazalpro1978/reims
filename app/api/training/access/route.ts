import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/serverAuth';
import { sendMail } from '@/lib/inquiryNotify';

export const dynamic = 'force-dynamic';
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** The person's current standing: none | pending | approved (one download waiting) | denied. A used approval counts as none. */
async function standing(uid: string): Promise<'none' | 'pending' | 'approved' | 'denied'> {
  const { data } = await admin.from('training_access_requests').select('status').eq('user_id', uid)
    .order('requested_at', { ascending: false }).limit(1).maybeSingle();
  const s = data?.status as string | undefined;
  return s === 'pending' || s === 'approved' || s === 'denied' ? s : 'none';
}

/** GET /api/training/access -> { status, unlimited } */
export async function GET(req: NextRequest) {
  const a = await requireAuth(req);
  if (!a.ok) return a.response;
  if (a.auth.role === 'superuser') return NextResponse.json({ status: 'approved', unlimited: true });
  return NextResponse.json({ status: await standing(a.auth.uid), unlimited: false });
}

/** POST /api/training/access -> asks a superuser for one download. */
export async function POST(req: NextRequest) {
  const a = await requireAuth(req);
  if (!a.ok) return a.response;
  if (a.auth.role === 'superuser') return NextResponse.json({ status: 'approved', unlimited: true });

  const cur = await standing(a.auth.uid);
  if (cur === 'pending' || cur === 'approved') return NextResponse.json({ status: cur });

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from('training_access_requests').select('id', { count: 'exact', head: true })
    .eq('user_id', a.auth.uid).gte('requested_at', since);
  if ((count ?? 0) >= 3) return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });

  const { error } = await admin.from('training_access_requests').insert({
    user_id: a.auth.uid, user_email: a.auth.email, user_name: a.auth.fullName, status: 'pending',
  });
  if (error) {
    if (error.code === '23505') return NextResponse.json({ status: 'pending' });
    return NextResponse.json({ error: 'Could not send the request. Please try again.' }, { status: 500 });
  }

  // Tell the superusers (best effort: the request also shows in User Management)
  try {
    const { data: sus } = await admin.from('profiles').select('email').eq('role', 'superuser').eq('is_active', true);
    const html = `<p>${esc(a.auth.fullName || a.auth.email)} (${esc(a.auth.email)}) has asked for the REIMS Training Manual (PDF).</p>`
      + `<p>Approve or deny it in REIMS under Administration &gt; User Management. An approval allows one download.</p>`;
    for (const s of sus ?? []) if (s.email) await sendMail(s.email as string, 'Training manual access request', html);
  } catch { /* ignore */ }

  return NextResponse.json({ status: 'pending' });
}
