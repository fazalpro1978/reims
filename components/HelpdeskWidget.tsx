'use client';

import { useEffect, useMemo, useState } from 'react';
import { sanitizeHelpdeskText } from '../lib/helpdeskSanitize';
import { authedFetch } from '../lib/authedFetch';

interface Suggestion { id: string; title: string; steps: string[] }
type Result = { ticketNo: string; duplicate: boolean; emailed: number; emailFailed?: number; suggestions: Suggestion[] };

/**
 * EX Hub / Helpdesk: paste an error, see exactly what will be sent (secrets and personal details already removed),
 * optionally check known fixes (read-only), then create a ticket. Plain text only; nothing pasted is ever executed.
 */
export default function HelpdeskWidget({ variant = 'text' }: { variant?: 'text' | 'icon' | 'host' }) {
  const [open, setOpen]       = useState(false);
  const [text, setText]       = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy]       = useState<'ticket' | 'match' | null>(null);
  const [error, setError]     = useState('');
  const [result, setResult]   = useState<Result | null>(null);
  const [hints, setHints]     = useState<Suggestion[] | null>(null);

  // 'host' (mounted once in AppShell) owns the modal for signed-in pages; the title-bar icon and the sidebar's
  // "Help & Support" item just fire this window event.
  useEffect(() => {
    if (variant !== 'host') return;
    const h = () => setOpen(true);
    window.addEventListener('open-exhub', h);
    return () => window.removeEventListener('open-exhub', h);
  }, [variant]);

  const preview = useMemo(() => sanitizeHelpdeskText(text), [text]);
  const route   = typeof window !== 'undefined' ? window.location.pathname : '/login';

  function close() { setOpen(false); setText(''); setContact(''); setError(''); setResult(null); setHints(null); }

  async function post(path: string, payload: object) {
    const res = await authedFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, j };
  }

  async function checkFixes() {
    setBusy('match'); setError('');
    try {
      const r = await post('/api/helpdesk/match', { errorText: text });
      setHints(r.ok ? (r.j.suggestions ?? []) : []);
      if (!r.ok) setError(r.status === 429 ? 'Too many requests — wait a minute.' : 'Could not check known fixes.');
    } catch { setError('Network error — try again.'); }
    setBusy(null);
  }

  async function createTicket() {
    setBusy('ticket'); setError('');
    try {
      const r = await post('/api/helpdesk/ticket', { errorText: text, route, contact });
      if (!r.ok) setError(r.j.error ?? 'Could not create the ticket.');
      else setResult(r.j as Result);
    } catch { setError('Network error — nothing was sent.'); }
    setBusy(null);
  }

  return (
    <>
      {variant === 'host' ? null : variant === 'icon' ? (
        <button type="button" onClick={() => window.dispatchEvent(new Event('open-exhub'))} title="EX Hub — Help & Support: report a problem" aria-label="Help & Support"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#86efac] hover:bg-[#1e1e1e] transition-colors">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
            <circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01" />
          </svg>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} title="EX Hub — Helpdesk: report a problem"
          className="inline-flex items-center gap-1.5 rounded-md border border-[#c9a84c40] bg-[#c9a84c12] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#c9a84c] hover:bg-[#c9a84c22] transition-colors">
          EX Hub
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,.75)' }}
          onClick={e => { if (e.target === e.currentTarget) close(); }}>
          <div className="w-full max-w-lg rounded-2xl border border-[#2a2a2a] bg-[#0d0d0d] p-5 text-left shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#e0e0e0]">EX Hub · Helpdesk</p>
                <p className="mt-0.5 text-[11px] text-[#666]">Paste the error you see. An administrator is emailed with a ticket number.</p>
              </div>
              <button onClick={close} className="text-[#555] hover:text-[#ccc] text-lg leading-none" aria-label="Close">×</button>
            </div>

            {result ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-[#10b98133] bg-[#10b98110] px-4 py-3">
                  <p className="text-[11px] text-[#10b981] uppercase tracking-wider font-bold">{result.duplicate ? 'Already reported' : 'Ticket created'}</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#e8e8e8]">{result.ticketNo}</p>
                  <p className="mt-1 text-[11px] text-[#888]">
                    {result.duplicate ? 'The same report was filed a moment ago, so no new email was sent. ' : ''}
                    {!result.duplicate && result.emailed > 0 && `Administrators have been emailed (${result.emailed}). `}
                    {!result.duplicate && result.emailed === 0 && 'The ticket is saved, but the notification email could not be sent — please also tell your administrator. '}
                    Quote this number when you follow up.
                  </p>
                </div>
                {result.suggestions.length > 0 && <Fixes list={result.suggestions} />}
                <button onClick={close} className="w-full rounded-lg bg-[#c9a84c] py-2 text-sm font-bold text-[#0f0f0f] hover:bg-[#dfc070]">Done</button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <textarea value={text} onChange={e => setText(e.target.value.slice(0, 8000))} rows={6} autoFocus
                  placeholder="Paste the error message as plain text…"
                  className="w-full resize-none rounded-lg border border-[#2a2a2a] bg-[#111] px-3 py-2 text-xs text-[#e0e0e0] placeholder-[#444] outline-none focus:border-[#c9a84c]" />
                <p className="text-[10px] leading-relaxed text-[#555]">
                  Plain text only. Passwords, tokens, email addresses and phone numbers are removed automatically before anything is sent. Do not paste anything secret on purpose.
                </p>
                <input value={contact} onChange={e => setContact(e.target.value.slice(0, 120))} placeholder="Your email or phone (optional; defaults to your sign-in email if left blank)"
                  className="w-full rounded-lg border border-[#2a2a2a] bg-[#111] px-3 py-2 text-xs text-[#e0e0e0] placeholder-[#444] outline-none focus:border-[#c9a84c]" />
                {text.trim().length >= 10 && (
                  <details className="rounded-lg border border-[#1e1e1e] bg-[#0a0a0a] px-3 py-2">
                    <summary className="cursor-pointer text-[11px] text-[#888]">What will be sent</summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[11px] text-[#aaa]">{preview}</pre>
                  </details>
                )}
                {hints && (hints.length ? <Fixes list={hints} /> : <p className="text-[11px] text-[#666]">No known fix matched. Create a ticket and an administrator will look at it.</p>)}
                {error && <p className="text-[11px] text-[#ef4444]">{error}</p>}
                <div className="flex gap-2">
                  <button onClick={createTicket} disabled={busy !== null || text.trim().length < 10}
                    className="flex-1 rounded-lg bg-[#c9a84c] py-2 text-sm font-bold text-[#0f0f0f] hover:bg-[#dfc070] disabled:opacity-40">
                    {busy === 'ticket' ? 'Creating…' : 'Create Ticket'}
                  </button>
                  <button onClick={checkFixes} disabled={busy !== null || text.trim().length < 10}
                    className="rounded-lg border border-[#2a2a2a] px-3 text-xs text-[#aaa] hover:text-[#e0e0e0] disabled:opacity-40">
                    {busy === 'match' ? 'Checking…' : 'Check known fixes'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Fixes({ list }: { list: Suggestion[] }) {
  return (
    <div className="space-y-2 rounded-lg border border-[#1e1e1e] bg-[#0a0a0a] p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-[#888]">Known fixes</p>
      {list.map(s => (
        <div key={s.id}>
          <p className="text-xs font-semibold text-[#ddd]">{s.title}</p>
          <ul className="ml-4 list-disc text-[11px] text-[#999]">{s.steps.map((st, i) => <li key={i}>{st}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}
