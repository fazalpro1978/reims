-- Training manual (PDF) access gateway: a user requests, a superuser approves, the approval is good for ONE download.
-- Safe to run more than once. Only the server (service role) touches this table.

CREATE TABLE IF NOT EXISTS public.training_access_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  user_email    text,
  user_name     text,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','used')),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  decided_by    uuid,
  decided_by_name text,
  decided_at    timestamptz,
  used_at       timestamptz
);

-- At most one open (pending or approved, not yet used) request per person
CREATE UNIQUE INDEX IF NOT EXISTS training_access_one_open
  ON public.training_access_requests (user_id) WHERE status IN ('pending','approved');
CREATE INDEX IF NOT EXISTS training_access_status_idx ON public.training_access_requests (status, requested_at DESC);

ALTER TABLE public.training_access_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_access_requests TO service_role;
