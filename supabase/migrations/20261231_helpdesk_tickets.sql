-- EX Hub / Helpdesk tickets. Written only by the server (service role); no client policies, so RLS blocks direct access.
CREATE TABLE IF NOT EXISTS public.helpdesk_tickets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq           bigint GENERATED ALWAYS AS IDENTITY,
  ticket_no     text UNIQUE,
  error_text    text NOT NULL,            -- already sanitised (tokens / emails / phones removed) before it gets here
  text_hash     text NOT NULL,            -- hash of the sanitised text, used to collapse repeat submissions
  route         text,
  reporter_contact text,                  -- optional, typed by the reporter on purpose (email or phone) so admins can reply; never part of error_text
  user_agent    text,
  session_meta  jsonb NOT NULL DEFAULT '{}'::jsonb,   -- non-secret only: source, authenticated, role
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  emailed_to    int  NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.helpdesk_set_ticket_no() RETURNS trigger AS $$
BEGIN
  NEW.ticket_no := 'HD-' || to_char(now(), 'YYYY') || '-' || lpad(NEW.seq::text, 4, '0');
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS helpdesk_ticket_no ON public.helpdesk_tickets;
CREATE TRIGGER helpdesk_ticket_no BEFORE INSERT ON public.helpdesk_tickets
  FOR EACH ROW EXECUTE FUNCTION public.helpdesk_set_ticket_no();

CREATE INDEX IF NOT EXISTS helpdesk_tickets_created_idx ON public.helpdesk_tickets (created_at DESC);
CREATE INDEX IF NOT EXISTS helpdesk_tickets_hash_idx    ON public.helpdesk_tickets (text_hash, created_at DESC);

ALTER TABLE public.helpdesk_tickets ENABLE ROW LEVEL SECURITY;

-- This project does not auto-grant new tables to service_role; without this the server gets "permission denied".
GRANT SELECT, INSERT, UPDATE, DELETE ON public.helpdesk_tickets TO service_role;
