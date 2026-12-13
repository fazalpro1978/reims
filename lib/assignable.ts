import type { SupabaseClient } from '@supabase/supabase-js';
import { roleHasPermission } from '@/lib/permissionsServer';

/** Roles that may be a Synergy inquiry HANDLER. Fixed (not matrix-configurable): oversight stays with administrators and superusers. */
export const HANDLER_ROLES = ['superuser', 'administrator'] as const;
/** Roles that may be @mentioned, and the pool a CONSULTANT is drawn from (narrowed by the matrix key synergy.consultant_eligible). */
export const ASSIGNABLE_ROLES = ['superuser', 'administrator', 'staff', 'agent', 'broker'] as const;

const ROLE_ORDER: Record<string, number> = { superuser: 0, administrator: 1, staff: 2, agent: 3, broker: 4 };
export const byRoleThenName = <T extends { role?: string | null; full_name?: string | null }>(a: T, b: T) =>
  (ROLE_ORDER[a.role ?? ''] ?? 9) - (ROLE_ORDER[b.role ?? ''] ?? 9) || (a.full_name ?? '').localeCompare(b.full_name ?? '');

export interface Consultant { agent_code: string; full_name: string; email: string | null; role: string | null }

function candidateCodes(fullName: string): string[] {
  const parts = fullName.trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? 'X', last = parts[parts.length - 1]?.[0] ?? 'X', second = parts[0]?.[1] ?? 'X';
  return [first + last, first + second, last + first, ...(parts[0]?.slice(0, 2) ? [parts[0].slice(0, 2)] : [])].filter(c => c.length === 2);
}

/**
 * The single list of people who can be a CONSULTANT: every ACTIVE user in User Management whose role is eligible in the
 * role matrix (synergy.consultant_eligible), plus consultants a superuser registered with "+ Register New Agent" (no login).
 * Anyone active who has no agent
 * code yet is given one here and mirrored into cr_agents, which is what assignment emails and access rules look up.
 */
export async function loadConsultants(admin: SupabaseClient<any, any, any>): Promise<Consultant[]> {
  const [{ data: profs }, { data: reg }] = await Promise.all([
    admin.from('profiles').select('id, email, full_name, role, agent_code, is_active'),
    admin.from('cr_agents').select('agent_code, full_name, email'),
  ]);
  const profiles = (profs ?? []) as { id: string; email: string; full_name: string | null; role: string; agent_code: string | null; is_active: boolean }[];
  const registry = (reg ?? []) as { agent_code: string; full_name: string; email: string | null }[];
  const used = new Set<string>([...registry.map(r => r.agent_code), ...profiles.map(p => p.agent_code).filter((c): c is string => !!c)]);
  const regByEmail = new Map(registry.filter(r => r.email).map(r => [r.email!.toLowerCase(), r]));

  const out: Consultant[] = [];
  for (const p of profiles) {
    if (!p.is_active || !(ASSIGNABLE_ROLES as readonly string[]).includes(p.role)) continue;
    if (!(await roleHasPermission(p.role, 'synergy.consultant_eligible'))) continue;
    let code = p.agent_code;
    const name = p.full_name ?? p.email;
    if (!code) {
      try {
        const existing = regByEmail.get(p.email.toLowerCase());          // already in the registry under this email
        code = existing?.agent_code ?? candidateCodes(name).find(c => !used.has(c)) ?? null;
        if (!code) { const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; for (let i = 0; i < 300 && !code; i++) { const c = L[Math.floor(Math.random() * 26)] + L[Math.floor(Math.random() * 26)]; if (!used.has(c)) code = c; } }
        if (code) {
          used.add(code);
          await admin.from('profiles').update({ agent_code: code }).eq('id', p.id);
          if (!existing) await admin.from('cr_agents').insert({ agent_code: code, full_name: name, email: p.email.toLowerCase() });
        }
      } catch { code = null; }
    }
    if (code) out.push({ agent_code: code, full_name: name, email: p.email, role: p.role });
  }
  // Registry-only consultants (no user account). Skip any whose email belongs to a user: that person is judged by their profile (active, eligible role).
  const profileEmails = new Set(profiles.map(p => p.email.toLowerCase()));
  for (const r of registry) {
    if (r.email && profileEmails.has(r.email.toLowerCase())) continue;
    if (out.some(o => o.agent_code === r.agent_code)) continue;
    out.push({ agent_code: r.agent_code, full_name: r.full_name, email: r.email, role: null });
  }
  return out.sort((a, b) => a.agent_code.localeCompare(b.agent_code));
}
