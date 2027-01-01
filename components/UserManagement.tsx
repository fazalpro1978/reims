'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@supabase/supabase-js';
import { useAuth } from '../contexts/AuthContext';
import TrainingRequestsPanel from './TrainingRequestsPanel';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

const ROLES = ['superuser','administrator','staff','agent','public'] as const;
const CREATE_ROLES = ['superuser','administrator','staff','agent','broker','third_party','public'] as const;
type Role = typeof ROLES[number];

const ROLE_LABEL: Record<Role, string> = {
  superuser: 'Superuser', administrator: 'Administrator', staff: 'Staff',
  agent: 'Agent', public: 'Public',
};

const ROLE_COLOR: Record<Role, string> = {
  superuser: '#c9a84c', administrator: '#3b82f6', staff: '#10b981',
  agent: '#8b5cf6', public: '#64748b',
};

interface UserRow {
  id:          string;
  email:       string;
  full_name:   string | null;
  role:        Role;
  department:  string | null;
  platforms:   string[] | null;
  is_active:   boolean;
  created_at:  string;
}

export default function UserManagement() {
  const { user: me, can } = useAuth();
  const canAdd = can('admin.users.add');
  const canDelete = can('admin.users.delete');
  const [users,   setUsers  ] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving,     setSaving    ] = useState<string | null>(null);
  const [introducing, setIntroducing] = useState<string | null>(null);
  const [annBusy, setAnnBusy] = useState(false);
  const [annConfirm, setAnnConfirm] = useState(false);
  const [annMsg, setAnnMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [introMsg,    setIntroMsg  ] = useState<{ id: string; ok: boolean; msg?: string } | null>(null);
  const [error,       setError     ] = useState('');
  const [showAdd,   setShowAdd   ] = useState(false);
  // Deep link from Synergy ("Add User in User Management"): /admin/users?add=1 opens the Add User form
  useEffect(() => { if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('add') === '1' && can('admin.users.add')) setShowAdd(true); }, [me?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [addForm,   setAddForm   ] = useState({ email: '', full_name: '', role: 'staff', reims: true, dinges: false });
  const [adding,    setAdding    ] = useState(false);
  const [addErr,    setAddErr    ] = useState('');
  const [delTarget, setDelTarget ] = useState<UserRow | null>(null);
  const [delConfirm, setDelConfirm] = useState('');
  const [deleting,  setDeleting  ] = useState(false);
  const [delErr,    setDelErr    ] = useState('');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) { setLoading(false); return; }

    const res = await fetch('/api/admin/users', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (res.ok) setUsers(json.users ?? []);
    else setError(json.error ?? 'Failed to load users');
    setLoading(false);
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  async function patch(id: string, updates: Partial<{ role: Role; is_active: boolean; platforms: string[] }>) {
    setSaving(id); setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch('/api/admin/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id, ...updates }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setUsers(prev => prev.map(u => u.id === id ? { ...u, ...json.user } : u));
      } else {
        setError(json.error ?? 'Update failed');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error — please retry');
    } finally {
      setSaving(null);
    }
  }

  const canAssignSuperuser = me?.role === 'superuser';
  const isSuperuser        = me?.role === 'superuser';

  async function addUser() {
    setAdding(true); setAddErr('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ email: addForm.email, full_name: addForm.full_name, role: addForm.role,
          platforms: [addForm.reims && 'reims', addForm.dinges && 'dinges'].filter(Boolean) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setAddErr(json.error ?? 'Could not add user'); return; }
      setUsers(prev => [...prev, json.user]);
      setShowAdd(false);
      setAddForm({ email: '', full_name: '', role: 'staff', reims: true, dinges: false });
    } catch (e) { setAddErr(e instanceof Error ? e.message : 'Network error'); }
    finally { setAdding(false); }
  }

  async function deleteUser() {
    if (!delTarget) return;
    setDeleting(true); setDelErr('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ id: delTarget.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setDelErr(json.error ?? 'Delete failed'); return; }
      setUsers(prev => prev.filter(u => u.id !== delTarget.id));
      setDelTarget(null); setDelConfirm('');
    } catch (e) { setDelErr(e instanceof Error ? e.message : 'Network error'); }
    finally { setDeleting(false); }
  }

  // Superuser: send the EX Hub introduction email (test to self, or to every active REIMS user after confirming).
  async function announce(mode: 'test' | 'all') {
    setAnnBusy(true); setAnnMsg(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/users/announce-exhub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ mode, confirm: mode === 'all' }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setAnnMsg({ ok: false, text: j?.error ?? `Failed (${res.status})` });
      else setAnnMsg({ ok: j.failed === 0, text: `${j.sent} of ${j.total} sent${j.failed ? ` — ${j.failed} failed: ${(j.results as { email: string; ok: boolean; reason?: string }[]).filter(r => !r.ok).map(r => `${r.email} (${r.reason})`).join('; ')}` : ''}.` });
    } catch { setAnnMsg({ ok: false, text: 'Network error — nothing confirmed sent.' }); }
    setAnnBusy(false); setAnnConfirm(false);
  }

  async function sendIntro(id: string) {
    setIntroducing(id); setIntroMsg(null); setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch('/api/admin/users/introduce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id }),
      });
      const j = res.ok ? null : await res.json().catch(() => null);
      setIntroMsg({ id, ok: res.ok, msg: res.ok ? undefined : (j?.error ?? `Email failed (${res.status})`) });
    } catch {
      setIntroMsg({ id, ok: false, msg: 'Network error — email not sent' });
    } finally {
      setIntroducing(null);
      setTimeout(() => setIntroMsg(null), 9000);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 rounded-full border-2 border-[#c9a84c]/30 border-t-[#c9a84c] animate-spin" />
      </div>
    );
  }

  return (
    <div>
      {error && (
        <div className="mb-4 px-3 py-2.5 rounded-lg bg-red-950/30 border border-red-900/30 text-red-400 text-xs">
          {error}
        </div>
      )}

      {isSuperuser && <TrainingRequestsPanel />}

      {canAdd && (
        <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
          {annMsg && <span className={`mr-auto text-xs ${annMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{annMsg.text}</span>}
          {isSuperuser && (annConfirm ? (
            <>
              <span className="text-xs text-[#aaa]">Email the EX Hub introduction to every active REIMS user?</span>
              <button disabled={annBusy} onClick={() => announce('all')} className="px-3 py-2 rounded-lg text-sm font-bold bg-[#c9a84c] text-[#111] disabled:opacity-50">{annBusy ? 'Sending…' : 'Yes, send'}</button>
              <button disabled={annBusy} onClick={() => setAnnConfirm(false)} className="px-3 py-2 rounded-lg text-sm border border-[#2a2a2a] text-[#aaa]">Cancel</button>
            </>
          ) : (
            <>
              <button disabled={annBusy} onClick={() => announce('test')} className="px-3 py-2 rounded-lg text-sm border border-[#2a2a2a] text-[#aaa] hover:text-[#e0e0e0] disabled:opacity-50">{annBusy ? 'Sending…' : 'EX Hub email: test to me'}</button>
              <button disabled={annBusy} onClick={() => setAnnConfirm(true)} className="px-3 py-2 rounded-lg text-sm border border-[#2a2a2a] text-[#aaa] hover:text-[#e0e0e0] disabled:opacity-50">EX Hub email: send to all</button>
            </>
          ))}
          <button onClick={() => { setShowAdd(true); setAddErr(''); }}
            className="px-3 py-2 rounded-lg text-sm font-bold bg-[#c9a84c] text-[#111] hover:bg-[#dfc070] transition-colors">+ Add User</button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#1e1e1e]">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#111] border-b border-[#1e1e1e] text-[10px] font-bold uppercase tracking-[0.12em] text-[#555]">
              <th className="text-left px-4 py-3">Name</th>
              <th className="text-left px-4 py-3">Email</th>
              <th className="text-left px-4 py-3 w-[160px]">Role</th>
              <th className="text-left px-4 py-3">Platforms</th>
              <th className="text-center px-4 py-3 w-[90px]">Status</th>
              {(isSuperuser || canDelete) && <th className="text-center px-4 py-3 w-[90px]"></th>}
            </tr>
          </thead>
          <tbody>
            {users.map((u, i) => {
              const isSelf       = u.id === me?.id;
              const isSaving     = saving === u.id;
              const roleColor    = ROLE_COLOR[u.role] ?? '#888';

              return (
                <tr
                  key={u.id}
                  className={`border-b border-[#151515] transition-colors ${i % 2 === 0 ? 'bg-[#0d0d0d]' : 'bg-[#0a0a0a]'} ${!u.is_active ? 'opacity-45' : ''}`}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                        style={{ background: `${roleColor}18`, border: `1px solid ${roleColor}30`, color: roleColor }}
                      >
                        {(u.full_name ?? u.email).split(' ').slice(0,2).map(w => w[0]).join('').toUpperCase()}
                      </div>
                      <span className="text-[#d0d0d0] font-medium truncate">
                        {u.full_name ?? '—'}
                        {isSelf && <span className="ml-1.5 text-[9px] text-[#555] font-normal">(you)</span>}
                      </span>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-[#888] text-xs font-mono">{u.email}</td>

                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      disabled={isSelf || isSaving}
                      onChange={e => patch(u.id, { role: e.target.value as Role })}
                      className="bg-[#111] border border-[#2a2a2a] rounded-lg px-2 py-1.5 text-xs w-full focus:outline-none focus:border-[#c9a84c] disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ color: roleColor }}
                    >
                      {ROLES.filter(r => r !== 'superuser' || canAssignSuperuser).map(r => (
                        <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                      ))}
                    </select>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex gap-1.5 flex-wrap">
                      {([['reims','REIMS'],['dinges','AXIOM']] as [string,string][]).map(([p, label]) => {
                        const active = (u.platforms ?? []).includes(p);
                        const isLocked = isSelf || isSaving;
                        return (
                          <button
                            key={p}
                            disabled={isLocked}
                            onClick={() => {
                              const cur  = u.platforms ?? [];
                              const next = active ? cur.filter(x => x !== p) : [...cur, p];
                              patch(u.id, { platforms: next });
                            }}
                            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                              background: active ? `${p === 'reims' ? '#c9a84c' : '#3b82f6'}18` : '#1a1a1a',
                              border:     `1px solid ${active ? (p === 'reims' ? '#c9a84c40' : '#3b82f640') : '#2a2a2a'}`,
                              color:      active ? (p === 'reims' ? '#c9a84c' : '#3b82f6') : '#555',
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </td>

                  <td className="px-4 py-3 text-center">
                    <button
                      disabled={isSelf || isSaving}
                      onClick={() => patch(u.id, { is_active: !u.is_active })}
                      className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                        u.is_active
                          ? 'bg-[#10b98118] text-[#10b981] border border-[#10b98130] hover:bg-[#ef444415] hover:text-[#ef4444] hover:border-[#ef444430]'
                          : 'bg-[#ef444415] text-[#ef4444] border border-[#ef444430] hover:bg-[#10b98118] hover:text-[#10b981] hover:border-[#10b98130]'
                      }`}
                    >
                      {isSaving ? '…' : u.is_active ? 'Active' : 'Inactive'}
                    </button>
                  </td>

                  {(isSuperuser || canDelete) && (
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      {isSuperuser && <button
                        disabled={isSelf || introducing === u.id}
                        onClick={() => sendIntro(u.id)}
                        title="Send introduction email"
                        className="w-7 h-7 rounded-lg flex items-center justify-center mx-auto transition-all disabled:opacity-30 disabled:cursor-not-allowed hover:bg-[#c9a84c18] border border-transparent hover:border-[#c9a84c30]"
                        style={{ color: introMsg?.id === u.id ? (introMsg.ok ? '#10b981' : '#ef4444') : '#555' }}
                      >
                        {introducing === u.id ? (
                          <div className="w-3.5 h-3.5 rounded-full border border-current border-t-transparent animate-spin" />
                        ) : introMsg?.id === u.id ? (
                          introMsg.ok ? (
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 8l3.5 3.5L13 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                          ) : (
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
                          )
                        ) : (
                          <svg width="14" height="14" viewBox="0 0 20 20" fill="none"><rect x="2" y="4" width="16" height="13" rx="2" stroke="currentColor" strokeWidth="1.5"/><path d="M2 7l8 5 8-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
                        )}
                      </button>}
                      {introMsg?.id === u.id && !introMsg.ok && <p className="text-[9px] text-[#ef4444] max-w-[150px] mx-auto text-center mt-1 leading-tight">{introMsg.msg}</p>}
                      {canDelete && <button
                        disabled={isSelf}
                        onClick={() => { setDelTarget(u); setDelConfirm(''); setDelErr(''); }}
                        title={isSelf ? 'You cannot delete yourself' : 'Delete user'}
                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center ml-1 transition-all disabled:opacity-30 disabled:cursor-not-allowed text-[#555] hover:text-[#ef4444] hover:bg-[#ef444418]"
                      >
                        <svg width="14" height="14" viewBox="0 0 20 20" fill="none"><path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>

        {users.length === 0 && (
          <div className="text-center py-12 text-[#444] text-sm">
            No users found.
          </div>
        )}
      </div>

      <p className="text-[11px] text-[#444] mt-4">
        Only Superuser is authorised to invite new users.
      </p>

      {showAdd && (
        <div onClick={e => { if (e.target === e.currentTarget) setShowAdd(false); }} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.7)' }}>
          <div className="w-full max-w-md rounded-2xl border border-[#1e1e1e] bg-[#0d0d0d] p-5 space-y-3">
            <h3 className="text-base font-bold text-[#c9a84c]">Add User</h3>
            <p className="text-xs text-[#666]">The account is created active and approved. No password is set here — the user sets their own with <strong>Forgot Password</strong> (use the intro email button afterwards).</p>
            <input value={addForm.full_name} onChange={e => setAddForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Full name"
              className="w-full bg-[#111] border border-[#2a2a2a] rounded-lg px-3 py-2 text-sm text-[#ddd] focus:outline-none focus:border-[#c9a84c]" />
            <input value={addForm.email} onChange={e => setAddForm(f => ({ ...f, email: e.target.value }))} placeholder="Email" type="email"
              className="w-full bg-[#111] border border-[#2a2a2a] rounded-lg px-3 py-2 text-sm text-[#ddd] focus:outline-none focus:border-[#c9a84c]" />
            <select value={addForm.role} onChange={e => setAddForm(f => ({ ...f, role: e.target.value }))}
              className="w-full bg-[#111] border border-[#2a2a2a] rounded-lg px-3 py-2 text-sm text-[#ddd] focus:outline-none focus:border-[#c9a84c]">
              {CREATE_ROLES.map(r => <option key={r} value={r}>{r === 'third_party' ? 'Third Party' : r.charAt(0).toUpperCase() + r.slice(1)}</option>)}
            </select>
            <div className="flex gap-4 text-xs text-[#aaa]">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={addForm.reims} onChange={e => setAddForm(f => ({ ...f, reims: e.target.checked }))} /> REIMS</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={addForm.dinges} onChange={e => setAddForm(f => ({ ...f, dinges: e.target.checked }))} /> AXIOM</label>
            </div>
            {addErr && <p className="text-xs text-red-400">{addErr}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShowAdd(false)} className="px-3 py-2 rounded-lg text-sm border border-[#2a2a2a] text-[#888]">Cancel</button>
              <button onClick={addUser} disabled={adding || !addForm.email.trim() || !addForm.full_name.trim()}
                className="px-3 py-2 rounded-lg text-sm font-bold bg-[#c9a84c] text-[#111] disabled:opacity-50">{adding ? 'Adding…' : 'Add User'}</button>
            </div>
          </div>
        </div>
      )}

      {delTarget && (
        <div onClick={e => { if (e.target === e.currentTarget) setDelTarget(null); }} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.7)' }}>
          <div className="w-full max-w-md rounded-2xl border border-[#3a1a1a] bg-[#0d0d0d] p-5 space-y-3">
            <h3 className="text-base font-bold text-[#ef4444]">Delete user permanently?</h3>
            <p className="text-xs text-[#aaa]">This removes <strong>{delTarget.full_name ?? delTarget.email}</strong> ({delTarget.email}) and their sign-in. It cannot be undone. To keep their history and just block access, set them <strong>Inactive</strong> instead.</p>
            <p className="text-xs text-[#666]">Type the email to confirm:</p>
            <input value={delConfirm} onChange={e => setDelConfirm(e.target.value)} placeholder={delTarget.email}
              className="w-full bg-[#111] border border-[#2a2a2a] rounded-lg px-3 py-2 text-sm text-[#ddd] font-mono focus:outline-none focus:border-[#ef4444]" />
            {delErr && <p className="text-xs text-red-400">{delErr}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setDelTarget(null)} className="px-3 py-2 rounded-lg text-sm border border-[#2a2a2a] text-[#888]">Cancel</button>
              <button onClick={deleteUser} disabled={deleting || delConfirm.trim().toLowerCase() !== delTarget.email.toLowerCase()}
                className="px-3 py-2 rounded-lg text-sm font-bold bg-[#ef4444] text-white disabled:opacity-40">{deleting ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
