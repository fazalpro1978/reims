-- Mentions, assignment events and comment ledger entries.
-- Safe to run more than once. The app works without it (it falls back), but run it for the full audit trail.

-- 1. Bell: allow a dedicated 'mention' notification type
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('new_match','unit_blocked','new_inquiry','daily_digest','follow_up','card_assigned','broadcast','mention'));

-- 2. Inquiry events ledger: record assignments, status changes and mentions
ALTER TABLE public.cr_inquiry_events DROP CONSTRAINT IF EXISTS cr_inquiry_events_event_type_check;
ALTER TABLE public.cr_inquiry_events ADD CONSTRAINT cr_inquiry_events_event_type_check
  CHECK (event_type IN ('created','match_auto','match_manual','match_bulk','assignment','status','mention'));

-- 3. Thread comments are inquiry-level, so they have no unit code
ALTER TABLE public.cr_synergy_unit_activity_logs ALTER COLUMN unit_code DROP NOT NULL;
