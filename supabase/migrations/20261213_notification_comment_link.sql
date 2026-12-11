-- Lets a mention notification point at the exact thread comment, so clicking it can scroll to and highlight that comment.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS comment_id uuid;
