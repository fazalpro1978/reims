'use client';
import { useCallback, useEffect, useState } from 'react';
import { authedFetch } from '../lib/authedFetch';

interface Req { id: string; user_email: string | null; user_name: string | null; status: 'pending' | 'approved' | 'denied' | 'used'; requested_at: string; decided_by_name: string | null; decided_at: string | null; used_at: string | null; }
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString() : '');
const LABEL: Record<Req['status'], string> = { pending: 'Pending', approved: 'Approved, not yet downloaded', denied: 'Denied', used: 'Downloaded' };

/** Superuser only: approve or deny requests for the training manual PDF. */
export default function TrainingRequestsPanel() {
  const [rows, setRows] = useState<Req[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const r = await authedFetch('/api/admin/training-requests');
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setRows(j.requests as Req[]); setErr(''); } else setErr(j.error ?? 'Could not load training requests.');
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decide(id: string, decision: 'approve' | 'deny') {
    setBusy(id); setErr('');
    const r = await authedFetch('/api/admin/training-requests', { method: 'PATCH', body: JSON.stringify({ id, decision }) });
    if (!r.ok) setErr((await r.json().catch(() => ({}))).error ?? 'Could not save the decision.');
    setBusy(null); load();
  }

  const pending = (rows ?? []).filter(x => x.status === 'pending');
  const rest = (rows ?? []).filter(x => x.status !== 'pending').slice(0, 8);
  if (rows && rows.length === 0 && !err) return null;

  return (
    <div className="mb-4 rounded-xl border border-[#1e1e1e] bg-[#0d0d0d] p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-[#e0e0e0]">Training manual requests {pending.length > 0 && <span className="ml-1 rounded-full bg-[#c9a84c] px-2 py-0.5 text-[10px] font-bold text-[#111]">{pending.length} pending</span>}</p>
        <button onClick={load} className="text-[11px] text-[#38bdf8] hover:text-[#7dd3fc]">Refresh</button>
      </div>
      {err && <p className="mt-1 text-[11px] text-red-400">{err}</p>}
      <ul className="mt-2 space-y-1.5">
        {pending.map(x => (
          <li key={x.id} className="flex flex-wrap items-center gap-2 text-xs text-[#ccc]">
            <span className="mr-auto">{x.user_name || x.user_email} <span className="text-[#666]">({x.user_email}) · {fmt(x.requested_at)}</span></span>
            <button disabled={busy === x.id} onClick={() => decide(x.id, 'approve')} className="rounded-lg bg-[#c9a84c] px-3 py-1 text-xs font-bold text-[#111] disabled:opacity-50">Approve (1 download)</button>
            <button disabled={busy === x.id} onClick={() => decide(x.id, 'deny')} className="rounded-lg border border-[#2a2a2a] px-3 py-1 text-xs text-[#aaa] disabled:opacity-50">Deny</button>
          </li>
        ))}
        {rest.map(x => (
          <li key={x.id} className="text-[11px] text-[#777]">{x.user_name || x.user_email}: {LABEL[x.status]}{x.decided_by_name ? ` by ${x.decided_by_name}` : ''} {fmt(x.used_at ?? x.decided_at)}</li>
        ))}
      </ul>
    </div>
  );
}
