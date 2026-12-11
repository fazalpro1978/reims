import type { SupabaseClient } from '@supabase/supabase-js';

/** inquiry id → ref_no, so a notification can be turned into a /synergy?inquiry=… link. */
export async function refNosFor(admin: SupabaseClient<any, any, any>, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const uniq = Array.from(new Set(ids.filter((x): x is string => !!x)));
  const map = new Map<string, string>();
  if (!uniq.length) return map;
  const { data } = await admin.from('inquiries').select('id, ref_no').in('id', uniq);
  for (const r of (data ?? []) as { id: string; ref_no: string }[]) map.set(r.id, r.ref_no);
  return map;
}
