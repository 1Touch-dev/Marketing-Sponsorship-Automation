-- Email A/B: retry attempts + optional first_name for merge tokens.
-- Idempotent. Hand to Abhishek with PR follow-up.

ALTER TABLE public.email_ab_assignments
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS first_name text;

NOTIFY pgrst, 'reload schema';
