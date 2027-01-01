'use client';

import { useEffect, useMemo, useState } from 'react';
import { sanitizeHelpdeskText } from '../lib/helpdeskSanitize';
import { authedFetch } from '../lib/authedFetch';
import TrainingDownload from './TrainingDownload';
import { FAQ_GROUPS } from '../lib/helpdeskFaq';
import type { FaqEntry } from '../lib/helpdeskFaq';

interface Suggestion { id: string; title: string; steps: string[] }
type Result = { ticketNo: string; duplicate: boolean; emailed: number; emailFailed?: number; attached?: number; imagesFailed?: number; suggestions: Suggestion[] };

const STOP = new Set(['error', 'issue', 'problem', 'please', 'with', 'that', 'this', 'have', 'from', 'cannot', 'cant', 'unable', 'when', 'what', 'does', 'into', 'your', 'the', 'and', 'for', 'not']);
/** Word-match the pasted text against the FAQ. A word in the question or keywords counts double; needs a score of 2+. */
function relatedFaq(list: FaqEntry[], text: string): FaqEntry[] {
  const words = Array.from(new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])).filter(w => !STOP.has(w)).slice(0, 40);
  return list
    .map(e => {
      const head = `${e.q} ${e.kw ?? ''}`.toLowerCase(), body = e.a.join(' ').toLowerCase();
      return { e, score: words.reduce((n, w) => n + (head.includes(w) ? 2 : body.includes(w) ? 1 : 0), 0) };
    })
    .filter(x => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, 3).map(x => x.e);
}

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
  const [images, setImages] = useState<string[]>([]);
  const [faqHits, setFaqHits] = useState<FaqEntry[] | null>(null);
  const [view, setView]       = useState<'form' | 'faq'>('form');
  const [faq, setFaq]         = useState<FaqEntry[] | null>(null);
  const [faqErr, setFaqErr]   = useState('');
  const [q, setQ]             = useState('');
  const [openId, setOpenId]   = useState<string | null>(null);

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

  function close() { setOpen(false); setView('form'); setQ(''); setOpenId(null); setText(''); setContact(''); setImages([]); setFaqHits(null); setError(''); setResult(null); setHints(null); }

  async function post(path: string, payload: object) {
    const res = await authedFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, j };
  }

  async function checkFixes() {
    setBusy('match'); setError(''); setFaqHits(null);
    try {
      // Signed-in: look up related FAQ answers first (plain word matching, nothing is sent anywhere).
      if (variant === 'host') {
        const list = await loadFaq();
        if (list) setFaqHits(relatedFaq(list, text));
      }
      const r = await post('/api/helpdesk/match', { errorText: text });
      setHints(r.ok ? (r.j.suggestions ?? []) : []);
      if (!r.ok) setError(r.status === 429 ? 'Too many requests — wait a minute.' : 'Could not check known fixes.');
    } catch { setError('Network error — try again.'); }
    setBusy(null);
  }

  // FAQ is for signed-in users only (the host instance in AppShell), never on /login.
  async function loadFaq(): Promise<FaqEntry[] | null> {
    if (faq) return faq;
    const res = await authedFetch('/api/helpdesk/faq');
    const j = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(j.entries)) { setFaq(j.entries as FaqEntry[]); return j.entries as FaqEntry[]; }
    setFaqErr(j.error ?? 'Could not load the FAQ.');
    return null;
  }
  async function showFaq() { setView('faq'); setFaqErr(''); await loadFaq(); }
  function openAnswer(id: string) { setQ(''); setOpenId(id); setView('faq'); }

  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (faq ?? []).filter(e => terms.every(t => `${e.q} ${e.a.join(' ')} ${e.kw ?? ''} ${e.group}`.toLowerCase().includes(t)));
  }, [faq, q]);

  // Screenshots (signed-in only). Each image is redrawn on a canvas at most 1600px wide and saved as JPEG, which also
  // removes any hidden camera/location data. Only PNG, JPEG and WebP files are read.
  async function addImages(files: File[]) {
    setError('');
    const ok = files.filter(f => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (files.length && ok.length < files.length) setError('Only PNG, JPEG or WebP screenshots can be attached.');
    for (const f of ok) {
      if (images.length + 1 > 3) { setError('You can attach up to 3 screenshots.'); break; }
      try {
        const bmp = await createImageBitmap(f);
        const scale = Math.min(1, 1600 / bmp.width);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
        const ctx = c.getContext('2d'); if (!ctx) continue;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
        let out = c.toDataURL('image/jpeg', 0.82);
        if (out.length > 1_900_000) out = c.toDataURL('image/jpeg', 0.6);
        if (out.length > 1_900_000) { setError('A screenshot is too large. Crop it and try again.'); continue; }
        setImages(prev => (prev.length < 3 ? [...prev, out] : prev));
      } catch { setError('That image could not be read.'); }
    }
  }

  function reportFrom(e: FaqEntry) { setText(`${e.q} — `); setView('form'); }

  async function createTicket() {
    setBusy('ticket'); setError('');
    try {
      const r = await post('/api/helpdesk/ticket', { errorText: text, route, contact, ...(variant === 'host' && images.length ? { images } : {}) });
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
                <p className="mt-0.5 text-[11px] text-[#666]">{view === 'faq' && variant === 'host' ? 'Search answers to common problems.' : 'Paste the error you see. An administrator is emailed with a ticket number.'}</p>
              </div>
              <div className="flex items-center gap-3">
                {variant === 'host' && (
                  <button onClick={() => (view === 'faq' ? setView('form') : showFaq())}
                    className="text-sm font-bold text-[#38bdf8] hover:text-[#7dd3fc]">{view === 'faq' ? 'Report' : 'FAQ'}</button>
                )}
                <button onClick={close} className="text-[#555] hover:text-[#ccc] text-lg leading-none" aria-label="Close">×</button>
              </div>
            </div>

            {view === 'faq' && variant === 'host' ? (
              <div className="mt-4 space-y-3">
                <TrainingDownload />
                <input value={q} onChange={e => setQ(e.target.value.slice(0, 100))} placeholder="Search the FAQ…" autoFocus
                  className="w-full rounded-lg border border-[#2a2a2a] bg-[#111] px-3 py-2 text-xs text-[#e0e0e0] placeholder-[#444] outline-none focus:border-[#c9a84c]" />
                {faqErr && <p className="text-[11px] text-[#ef4444]">{faqErr}</p>}
                {!faq && !faqErr && <p className="text-[11px] text-[#666]">Loading…</p>}
                {faq && shown.length === 0 && <p className="text-[11px] text-[#666]">No matching answer. Use Report to create a ticket.</p>}
                {FAQ_GROUPS.map(g => {
                  const items = shown.filter(e => e.group === g);
                  if (!items.length) return null;
                  return (
                    <div key={g}>
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#c9a84c]">{g}</p>
                      <div className="space-y-1">
                        {items.map(e => (
                          <div key={e.id} className="rounded-lg border border-[#1e1e1e] bg-[#0a0a0a]">
                            <button onClick={() => setOpenId(openId === e.id ? null : e.id)} className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs text-[#e0e0e0]">
                              <span>{e.q}</span><span className="text-[#666]">{openId === e.id ? '−' : '+'}</span>
                            </button>
                            {openId === e.id && (
                              <div className="border-t border-[#1e1e1e] px-3 py-2">
                                <ul className="list-disc space-y-1 pl-4 text-[11px] text-[#aaa]">{e.a.map((l, i) => <li key={i}>{l}</li>)}</ul>
                                {e.admin && <p className="mt-2 rounded bg-[#c9a84c12] px-2 py-1 text-[11px] text-[#c9a84c]"><b>Admin note:</b> {e.admin}</p>}
                                <button onClick={() => reportFrom(e)} className="mt-2 text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc]">Create Ticket from this error →</button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (<>

            {result ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-[#10b98133] bg-[#10b98110] px-4 py-3">
                  <p className="text-[11px] text-[#10b981] uppercase tracking-wider font-bold">{result.duplicate ? 'Already reported' : 'Ticket created'}</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#e8e8e8]">{result.ticketNo}</p>
                  <p className="mt-1 text-[11px] text-[#888]">
                    {result.duplicate ? 'The same report was filed a moment ago, so no new email was sent. ' : ''}
                    {!result.duplicate && result.emailed > 0 && `Administrators have been emailed (${result.emailed}). `}
                    {!result.duplicate && result.emailed === 0 && 'The ticket is saved, but the notification email could not be sent — please also tell your administrator. '}
                    {(result.attached ?? 0) > 0 && `${result.attached} screenshot(s) attached. `}{(result.imagesFailed ?? 0) > 0 && `${result.imagesFailed} screenshot(s) could not be stored. `}Quote this number when you follow up.
                  </p>
                </div>
                {result.suggestions.length > 0 && <Fixes list={result.suggestions} />}
                <button onClick={close} className="w-full rounded-lg bg-[#c9a84c] py-2 text-sm font-bold text-[#0f0f0f] hover:bg-[#dfc070]">Done</button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <textarea onPaste={e => { if (variant !== 'host') return; const f = Array.from(e.clipboardData.files); if (f.length) { e.preventDefault(); void addImages(f); } }} value={text} onChange={e => setText(e.target.value.slice(0, 8000))} rows={6} autoFocus
                  placeholder="Paste the error message as plain text…"
                  className="w-full resize-none rounded-lg border border-[#2a2a2a] bg-[#111] px-3 py-2 text-xs text-[#e0e0e0] placeholder-[#444] outline-none focus:border-[#c9a84c]" />
                <p className="text-[10px] leading-relaxed text-[#555]">
                  Plain text only. Passwords, tokens, email addresses and phone numbers are removed automatically before anything is sent. Do not paste anything secret on purpose.
                </p>
                <input value={contact} onChange={e => setContact(e.target.value.slice(0, 120))} placeholder="Your email or phone (optional; defaults to your sign-in email if left blank)"
                  className="w-full rounded-lg border border-[#2a2a2a] bg-[#111] px-3 py-2 text-xs text-[#e0e0e0] placeholder-[#444] outline-none focus:border-[#c9a84c]" />
                {variant === 'host' && (
                  <div className="rounded-lg border border-[#1e1e1e] bg-[#0a0a0a] px-3 py-2"
                    onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void addImages(Array.from(e.dataTransfer.files)); }}>
                    <div className="flex items-center justify-between gap-2">
                      <label className="cursor-pointer text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc]">
                        + Attach screenshot ({images.length}/3)
                        <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden"
                          onChange={e => { void addImages(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
                      </label>
                      <span className="text-[10px] text-[#555]">or paste / drop an image</span>
                    </div>
                    {images.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {images.map((src, i) => (
                          <div key={i} className="relative">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={src} alt={`Screenshot ${i + 1}`} className="h-16 w-24 rounded border border-[#2a2a2a] object-cover" />
                            <button onClick={() => setImages(prev => prev.filter((_, j) => j !== i))} aria-label="Remove screenshot"
                              className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-[#333] text-[10px] leading-4 text-[#ddd] hover:bg-[#ef4444]">×</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[#555]">Screenshots cannot be cleaned automatically. Crop out passwords, client details and anything private. They are emailed to administrators only.</p>
                  </div>
                )}
                {text.trim().length >= 10 && (
                  <details className="rounded-lg border border-[#1e1e1e] bg-[#0a0a0a] px-3 py-2">
                    <summary className="cursor-pointer text-[11px] text-[#888]">What will be sent</summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[11px] text-[#aaa]">{preview}</pre>
                  </details>
                )}
                {faqHits && faqHits.length > 0 && (
                  <div className="rounded-lg border border-[#1e1e1e] bg-[#0a0a0a] px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#c9a84c]">Related answers in the FAQ</p>
                    <ul className="mt-1 space-y-1">
                      {faqHits.map(e => (
                        <li key={e.id}><button onClick={() => openAnswer(e.id)} className="text-left text-[11px] font-semibold text-[#38bdf8] hover:text-[#7dd3fc]">{e.q} →</button></li>
                      ))}
                    </ul>
                  </div>
                )}
                {hints && (hints.length ? <Fixes list={hints} /> : !(faqHits && faqHits.length) && <p className="text-[11px] text-[#666]">No known fix matched. Create a ticket and an administrator will look at it.</p>)}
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
            </>)}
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
