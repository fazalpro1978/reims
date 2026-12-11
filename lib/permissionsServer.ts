import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAuth, AuthResult, Role } from '@/lib/serverAuth';
import { PERMISSIONS } from '@/lib/permissionDefaults';

type Row = { permission_key: string; role: string; level: string };
let cache: { at: number; rows: Row[] } | null = null;

async function loadRows(): Promise<Row[]> {
  if (cache && Date.now() - cache.at < 15_000) return cache.rows;
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const { data } = await sb.from('role_permissions').select('permission_key,role,level');
    cache = { at: Date.now(), rows: (data ?? []) as Row[] };
  } catch { cache = { at: Date.now(), rows: [] }; }
  return cache!.rows;
}

/** Matrix decision for (permission, role): a saved row wins, otherwise the built-in default. Superuser is always allowed. */
export async function roleHasPermission(role: string, key: string): Promise<boolean> {
  if (role === 'superuser') return true;
  const row = (await loadRows()).find(r => r.permission_key === key && r.role === role);
  if (row) return row.level !== 'none';
  return (PERMISSIONS[key] ?? []).includes(role as never);
}

/** requireAuth + matrix permission. `alsoRoles` keeps roles that were allowed by a fixed list (e.g. read-only access). */
export async function requirePermission(
  req: NextRequest, key: string, alsoRoles: Role[] = [],
): Promise<{ ok: true; auth: AuthResult } | { ok: false; response: NextResponse }> {
  const a = await requireAuth(req);
  if (!a.ok) return a;
  if (alsoRoles.includes(a.auth.role) || await roleHasPermission(a.auth.role, key)) return a;
  return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
}
