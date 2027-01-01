-- EX Hub screenshots: list of stored images on each ticket + a PRIVATE storage bucket.
-- The bucket is not public; only the server (service role) reads or writes it. Administrators delete images from Storage.
ALTER TABLE public.helpdesk_tickets ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('helpdesk-attachments', 'helpdesk-attachments', false, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg'];
