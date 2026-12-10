// Single source for links placed in emails / notifications.
// NEXT_PUBLIC_APP_URL wins unless it points at a *.vercel.app deployment host,
// in which case the canonical production domain is used instead.
export const CANONICAL_APP_URL = 'https://reims.propertyscape.io';

export function appUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/$/, '');
  if (!raw || /\.vercel\.app$/i.test(raw.replace(/^https?:\/\//i, '').split('/')[0])) return CANONICAL_APP_URL;
  return raw;
}
