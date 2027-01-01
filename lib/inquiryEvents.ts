import type { SupabaseClient } from '@supabase/supabase-js';

export type InquiryEventType = 'created' | 'match_auto' | 'match_manual' | 'match_bulk' | 'assignment' | 'status' | 'mention' | 'escalation';

// Audit write: a failure never breaks the user's action, but it is reported (returns false + server log) instead of skipped silently.
export async function logInquiryEvent(
  admin: SupabaseClient,
  inquiryId: string,
  type: InquiryEventType,
  actor: { name: string; email: string | null },
  details: Record<string, unknown> = {},
): Promise<boolean> {
  try {
    let code: string | null = null;
    if (actor.email) {
      const { data } = await admin.from('cr_agents').select('agent_code').eq('email', actor.email).maybeSingle();
      code = data?.agent_code ?? null;
    }
    const { error } = await admin.from('cr_inquiry_events').insert({
      inquiry_id: inquiryId, event_type: type,
      actor_name: actor.name, actor_email: actor.email, actor_code: code, details,
    });
    if (error) { console.error('[inquiry-events] ledger write failed:', error.message); return false; }
    return true;
  } catch (e) { console.error('[inquiry-events] ledger write failed:', e); return false; }
}

/** Writes a system line into the inquiry thread (inquiry_comments) so the thread carries the same audit trail as the ledger. */
export async function postThreadNote(
  admin: SupabaseClient,
  inquiryId: string,
  actor: { id: string | null; name: string },
  text: string,
): Promise<boolean> {
  try {
    const { error } = await admin.from('inquiry_comments').insert({ inquiry_id: inquiryId, author_id: actor.id, author_name: actor.name, body: text, mentions: [] });
    if (error) { console.error('[inquiry-events] thread note failed:', error.message); return false; }
    return true;
  } catch (e) { console.error('[inquiry-events] thread note failed:', e); return false; }
}
