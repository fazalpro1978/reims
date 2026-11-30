// ─────────────────────────────────────────────────────────────────────────────
// Publication gate — a listing may be ACTIVE only with proof of publication:
// at least one valid link on PropertyFinder (PF), Qatar Living (QL) or Other.
// Pure functions: used by the API routes (authoritative) and the Edit Listing form (early feedback).
// The link is checked for shape only — the page is never fetched.
// ─────────────────────────────────────────────────────────────────────────────

export type Channel = 'pf' | 'ql' | 'other';

export const CHANNELS: { id: Channel; label: string; field: 'published_pf_url' | 'published_ql_url' | 'published_other_url'; hint: string }[] = [
  { id: 'pf',    label: 'PropertyFinder', field: 'published_pf_url',    hint: 'https://www.propertyfinder.qa/…' },
  { id: 'ql',    label: 'Qatar Living',   field: 'published_ql_url',    hint: 'https://www.qatarliving.com/…' },
  { id: 'other', label: 'Other portal',   field: 'published_other_url', hint: 'https://…' },
];

const PF_HOST = /(^|\.)propertyfinder\.(qa|com\.qa)$/;
const QL_HOST = /(^|\.)qatarliving\.com$/;

// Hosts that can never be a public listing page
const isPrivateHost = (h: string) =>
  h === 'localhost' || /\.(local|internal|localhost|lan|home|corp)$/.test(h) || !h.includes('.') ||
  /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':') || h.startsWith('[');

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

export function validatePublicationUrl(channel: Channel, raw: unknown): UrlCheck {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { ok: false, error: 'Link is required' };
  if (s.length > 2048) return { ok: false, error: 'Link is too long' };
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, error: 'Not a valid link' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'Link must start with https://' };
  if (u.username || u.password) return { ok: false, error: 'Link must not contain a login' };
  const host = u.hostname.toLowerCase();
  if (isPrivateHost(host)) return { ok: false, error: 'Link must be a public website address' };
  if (u.pathname.replace(/\/+$/, '') === '') return { ok: false, error: 'Link must point to the listing page, not the home page' };

  if (channel === 'pf') {
    if (!PF_HOST.test(host)) return { ok: false, error: 'Must be on propertyfinder.qa or propertyfinder.com.qa' };
    if (host.startsWith('app.') || /\/(add|edit)-listing/.test(u.pathname)) {
      return { ok: false, error: 'This is the agent back-office, not the public listing — paste the published listing link' };
    }
  }
  if (channel === 'ql' && !QL_HOST.test(host)) return { ok: false, error: 'Must be on qatarliving.com' };
  return { ok: true, url: u.toString() };
}

export type PublicationUrls = Partial<Record<'published_pf_url' | 'published_ql_url' | 'published_other_url', string | null | undefined>>;

// Which channels currently carry a valid link
export function publishedChannels(p: PublicationUrls): Channel[] {
  return CHANNELS.filter(c => validatePublicationUrl(c.id, p[c.field]).ok).map(c => c.id);
}

export const hasValidPublication = (p: PublicationUrls) => publishedChannels(p).length > 0;

// Validate a request's links. Returns cleaned values (null = cleared) or per-field errors.
export function cleanPublicationInput(body: Record<string, unknown>):
  { values: PublicationUrls; errors: Record<string, string> } {
  const values: PublicationUrls = {}; const errors: Record<string, string> = {};
  for (const c of CHANNELS) {
    if (!(c.field in body)) continue;
    const raw = body[c.field];
    if (raw === null || (typeof raw === 'string' && raw.trim() === '')) { values[c.field] = null; continue; }
    const r = validatePublicationUrl(c.id, raw);
    if (r.ok) values[c.field] = r.url; else errors[c.field] = `${c.label}: ${r.error}`;
  }
  return { values, errors };
}

export const PUBLISH_BLOCKED_MESSAGE =
  'A listing can only be Active once it is published: add a valid PropertyFinder, Qatar Living or Other link first.';

// Statuses owned by Synergy Operations (leasing / occupancy) — not editable from the Edit Listing screen.
export const OPS_OWNED_STATUSES = ['leased', 'sold'];
