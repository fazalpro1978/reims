import { NextResponse } from 'next/server';
import {
  CHANNELS, cleanPublicationInput, hasValidPublication, PUBLISH_BLOCKED_MESSAGE, PublicationUrls,
} from '@/lib/publication';

type Existing = (PublicationUrls & { status?: string | null }) | null;

// Applies the publication rules to a create/update request.
// Returns either a 4xx response, or the cleaned fields to write (links + publication stamp + status).
export function applyPublicationGate(
  body: Record<string, unknown>,
  existing: Existing,
  actorName: string,
): { error: NextResponse } | { fields: Record<string, unknown> } {
  const { values, errors } = cleanPublicationInput(body);
  if (Object.keys(errors).length) {
    return { error: NextResponse.json({ error: Object.values(errors)[0], fields: errors, code: 'INVALID_PUBLICATION_URL' }, { status: 400 }) };
  }

  const prevStatus = existing?.status ?? null;
  const nextStatus = typeof body.status === 'string' ? body.status : prevStatus ?? 'inactive';

  // Listings are only Active or Inactive (Draft). Leased/Sold are not listing statuses.
  if (typeof body.status === 'string' && body.status !== 'active' && body.status !== 'inactive') {
    return { error: NextResponse.json({ error: 'Status must be Active or Inactive', code: 'INVALID_STATUS' }, { status: 400 }) };
  }

  const merged: PublicationUrls = {};
  CHANNELS.forEach(c => { merged[c.field] = c.field in values ? values[c.field] : existing?.[c.field] ?? null; });

  if (nextStatus === 'active' && !hasValidPublication(merged)) {
    return { error: NextResponse.json({ error: PUBLISH_BLOCKED_MESSAGE, code: 'PUBLICATION_REQUIRED' }, { status: 422 }) };
  }

  const fields: Record<string, unknown> = { ...values };
  if (nextStatus === 'active' && prevStatus !== 'active') { fields.published_at = new Date().toISOString(); fields.published_by = actorName; }
  return { fields };
}
