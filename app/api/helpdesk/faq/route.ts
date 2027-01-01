import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { FAQ } from '@/lib/helpdeskFaq';

export const dynamic = 'force-dynamic';

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

/**
 * GET /api/helpdesk/faq
 * Read-only static FAQ for signed-in users. Administrator and superuser also receive the short admin notes.
 * Stores and sends nothing. Searching happens in the browser over this list.
 */
export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return NextResponse.json({ error: 'Sign in to view the FAQ.' }, { status: 401 });
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return NextResponse.json({ error: 'Sign in to view the FAQ.' }, { status: 401 });
  const { data: p } = await admin.from('profiles').select('role, is_active').eq('id', user.id).maybeSingle();
  if (!p || p.is_active === false) return NextResponse.json({ error: 'Sign in to view the FAQ.' }, { status: 401 });
  const privileged = p.role === 'superuser' || p.role === 'administrator';
  const entries = FAQ.map(({ admin: note, ...e }) => (privileged && note ? { ...e, admin: note } : e));
  return NextResponse.json({ entries });
}
