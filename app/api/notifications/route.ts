import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/serverAuth';
import { refNosFor } from '@/lib/notificationEnrich';

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['superuser', 'administrator', 'staff']);
  if (!auth.ok) return auth.response;

  const unreadOnly = req.nextUrl.searchParams.get('unread') === 'true';

  // Only the signed-in user's own notifications (plus system-wide ones with no recipient)
  const me = auth.auth.email.replace(/"/g, '');
  let query = admin
    .from('notifications')
    .select('*')
    .or(`target_user_email.is.null,target_user_email.eq."${me}"`)
    .order('created_at', { ascending: false })
    .limit(50);

  if (unreadOnly) query = query.eq('is_read', false);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: 'Database error' }, { status: 500 });

  const refs = await refNosFor(admin, (data ?? []).map((n: { inquiry_id?: string }) => n.inquiry_id));
  const notifications = (data ?? []).map((n: { inquiry_id?: string; is_read: boolean }) => ({ ...n, ref_no: n.inquiry_id ? refs.get(n.inquiry_id) ?? null : null }));
  const unreadCount = notifications.filter((n: { is_read: boolean }) => !n.is_read).length;
  return NextResponse.json({ notifications, unreadCount });
}

export async function PATCH(req: NextRequest) {
  // Every signed-in role has a bell, and a user may only mark their own notifications read
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    const { ids, markAll } = await req.json() as { ids?: string[]; markAll?: boolean };
    const me = auth.auth.email.replace(/"/g, '');
    const mine = `target_user_email.is.null,target_user_email.eq."${me}"`;

    if (markAll) {
      await admin.from('notifications').update({ is_read: true }).eq('is_read', false).or(mine);
    } else if (ids && ids.length > 0) {
      await admin.from('notifications').update({ is_read: true }).in('id', ids).or(mine);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
