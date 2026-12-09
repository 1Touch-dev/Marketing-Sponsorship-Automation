-- Proposal A/B: attribute interest submissions to variant A/B.
-- Idempotent. Send to Abhishek before merge / apply on live.

ALTER TABLE public.proposal_interests
  ADD COLUMN IF NOT EXISTS variant text,
  ADD COLUMN IF NOT EXISTS visitor_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'proposal_interests_variant_check'
  ) THEN
    ALTER TABLE public.proposal_interests
      ADD CONSTRAINT proposal_interests_variant_check
      CHECK (variant IS NULL OR variant IN ('A', 'B'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS proposal_interests_proposal_variant_idx
  ON public.proposal_interests (proposal_id, variant);

NOTIFY pgrst, 'reload schema';
