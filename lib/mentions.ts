import type { SupabaseClient } from '@supabase/supabase-js';

export interface MentionProfile { id: string; email: string; full_name: string | null; phone: string | null; role: string; agent_code: string | null }

export async function loadActiveProfiles(admin: SupabaseClient): Promise<MentionProfile[]> {
  const { data } = await admin.from('profiles').select('id, email, full_name, phone, role, agent_code').eq('is_active', true);
  return (data ?? []) as MentionProfile[];
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Resolve @mentions against the active people list. For "@Ahmed Ali Testing successful" the longest
 * name that matches wins ("Ahmed Ali"), so trailing words are never mistaken for part of the name.
 * Matching ignores case and extra spaces. Anything that cannot be matched is returned in `unresolved`.
 */
export function resolveMentions(text: string, people: MentionProfile[]): { resolved: MentionProfile[]; unresolved: string[] } {
  const byName = new Map<string, MentionProfile[]>();
  people.forEach(p => { if (p.full_name) { const k = norm(p.full_name); byName.set(k, [...(byName.get(k) ?? []), p]); } });

  const resolved = new Map<string, MentionProfile>();
  const unresolved: string[] = [];
  const re = /(?<![A-Za-z0-9._%+-])@([A-Za-z][A-Za-z'’.-]*(?:\s+[A-Za-z][A-Za-z'’.-]*){0,4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const words = m[1].split(/\s+/);
    let hit: MentionProfile[] | null = null;
    for (let n = words.length; n >= 1 && !hit; n--) hit = byName.get(norm(words.slice(0, n).join(' '))) ?? null;
    if (hit) hit.forEach(p => resolved.set(p.id, p));
    else { const label = '@' + words.slice(0, 2).join(' '); if (!unresolved.includes(label)) unresolved.push(label); }
  }
  return { resolved: Array.from(resolved.values()), unresolved };
}
