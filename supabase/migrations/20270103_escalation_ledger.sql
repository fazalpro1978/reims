-- Escalation alerts: ledger event type, system-authored thread notes, and tier reset on ANY status change.
-- Safe to run more than once.

-- 1. Ledger: allow an 'escalation' event
ALTER TABLE public.cr_inquiry_events DROP CONSTRAINT IF EXISTS cr_inquiry_events_event_type_check;
ALTER TABLE public.cr_inquiry_events ADD CONSTRAINT cr_inquiry_events_event_type_check
  CHECK (event_type IN ('created','match_auto','match_manual','match_bulk','assignment','status','mention','escalation'));

-- 2. Thread: the escalation bot is not a signed-in user, so a system note has no author id
ALTER TABLE public.inquiry_comments ALTER COLUMN author_id DROP NOT NULL;

-- 3. A new status starts a new clock, so the alert tiers start again (previously only terminal statuses reset it)
CREATE OR REPLACE FUNCTION reset_escalation_tier()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.escalation_notified_tier := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reset_escalation_tier ON inquiries;
CREATE TRIGGER trg_reset_escalation_tier
  BEFORE UPDATE ON inquiries
  FOR EACH ROW EXECUTE FUNCTION reset_escalation_tier();
