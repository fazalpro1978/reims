'use client';
import { useEffect, useState } from 'react';
import { authedFetch } from '../lib/authedFetch';

type St = 'loading' | 'none' | 'pending' | 'approved' | 'denied';

/** "Training manual (PDF)" card inside EX Hub. A superuser approves each request; an approval allows one download. */
export default function TrainingDownload() {
  const [st, setSt] = useState<St>('loading');
  const [unlimited, setUnlimited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    authedFetch('/api/training/access').then(async r => {
      const j = await r.json().catch(() => ({}));
      if (!live) return;
      if (r.ok) { setSt(j.status as St); setUnlimited(!!j.unlimited); } else setSt('none');
    });
    return () => { live = false; };
  }, []);

  async function request() {
    setBusy(true); setMsg('');
    const r = await authedFetch('/api/training/access', { method: 'POST', body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setSt(j.status as St); else setMsg(j.error ?? 'Could not send the request.');
    setBusy(false);
  }

  async function download() {
    setBusy(true); setMsg('');
    const r = await authedFetch('/api/training/download', { method: 'POST', body: '{}' });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setMsg(j.error ?? 'Could not download the file.');
      if (r.status === 403) setSt('none');
      setBusy(false); return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url; a.download = 'REIMS-Training-Manual.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    if (!unlimited) setSt('none');
    setMsg(unlimited ? 'Downloaded.' : 'Downloaded. Request again if you need another copy.');
    setBusy(false);
  }

  const btn = 'rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50';
  return (
    <div className="rounded-lg border border-[#2a2a2a] bg-[#0a0a0a] p-3">
      <p className="text-xs font-semibold text-[#ddd]">Training manual (PDF)</p>
      <p className="mt-0.5 text-[11px] text-[#777]">A personal copy marked with your name. Access is approved by a superuser, one download per approval.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {st === 'loading' && <span className="text-[11px] text-[#666]">Checking…</span>}
        {(st === 'none' || st === 'denied') && <button disabled={busy} onClick={request} className={`${btn} bg-[#c9a84c] text-[#111]`}>{busy ? 'Sending…' : 'Request access'}</button>}
        {st === 'denied' && <span className="text-[11px] text-[#ef4444]">Your last request was not approved.</span>}
        {st === 'pending' && <span className="text-[11px] text-[#c9a84c]">Waiting for a superuser to approve.</span>}
        {st === 'approved' && <button disabled={busy} onClick={download} className={`${btn} bg-[#c9a84c] text-[#111]`}>{busy ? 'Preparing…' : unlimited ? 'Download training manual' : 'Download (one time)'}</button>}
        {msg && <span className="text-[11px] text-[#999]">{msg}</span>}
      </div>
    </div>
  );
}
