/**
 * Strips secrets and personal data from text a user pasted into the Helpdesk, BEFORE it is stored, logged or emailed.
 * Pure string handling: nothing here evaluates, executes or fetches anything. Safe to run in the browser (live preview) and on the server.
 */
const MAX_LEN = 4000;

const RULES: [RegExp, string | ((m: string, ...g: string[]) => string)][] = [
  [/<[^>]*>/g, ''],                                                                           // markup is never kept
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[token]'],                  // JWTs (Supabase sessions)
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [token]'],
  [/("(?:password|passwd|pwd|token|access_token|refresh_token|secret|apikey|api_key|authorization|cookie)"\s*:\s*)"[^"]*"/gi, '$1"[redacted]"'],
  [/\b(authorization|cookie|set-cookie|apikey|api[_-]?key|secret|access[_-]?token|refresh[_-]?token|token|password|passwd|pwd)\s*[:=]\s*[^\s,;&"']+/gi, '$1=[redacted]'],
  [/([?&#](?:token|token_hash|access_token|refresh_token|code|apikey|key|secret)=)[^&\s#]+/gi, '$1[redacted]'],
  [/\b(?:sk|pk|re|sbp|sb|ghp|gho|ghs|xox[bap])[_-][A-Za-z0-9_-]{12,}/gi, '[key]'],             // provider-style keys
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]'],
  [/\b[A-Fa-f0-9]{32,}\b/g, '[hex]'],
  [/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '[long-string]'],
];

// Phone numbers: 9+ digits with the usual separators. Dates and timestamps (2026-12-31 20:13) are left alone.
const PHONE = /(?<![\w])\+?\d[\d\s().-]{7,}\d(?![\w])/g;

export function sanitizeHelpdeskText(input: string): string {
  let t = String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')   // control characters
    .replace(/\r\n?/g, '\n');
  for (const [re, rep] of RULES) t = t.replace(re, rep as string);
  t = t.replace(PHONE, m => (m.replace(/\D/g, '').length >= 9 && !/^\d{4}-\d{2}-\d{2}/.test(m) ? '[phone]' : m));
  t = t.replace(/\n{4,}/g, '\n\n\n').trim();
  return t.length > MAX_LEN ? t.slice(0, MAX_LEN) + '\n[…truncated]' : t;
}

/** A route path only: no query string, no hash, plain path characters. */
export function sanitizeRoute(input: unknown): string | null {
  if (typeof input !== 'string' || !input.startsWith('/') || input.startsWith('//')) return null;
  const path = input.split(/[?#]/)[0].slice(0, 120);
  return /^[A-Za-z0-9/_\-.[\]]*$/.test(path) ? path : null;
}
