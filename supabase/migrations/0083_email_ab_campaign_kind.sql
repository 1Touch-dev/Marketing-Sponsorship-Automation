-- Campaign A/B: extend email_ab_tests with kind + campaign FKs.
-- Idempotent. Already applied on live (Abhishek); keep in repo for other envs.

ALTER TABLE public.email_ab_tests
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'email'
    CHECK (kind IN ('email', 'campaign')),
  ADD COLUMN IF NOT EXISTS campaign_a_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_b_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS email_ab_tests_tenant_kind_idx
  ON public.email_ab_tests (tenant_id, kind, created_at DESC);

NOTIFY pgrst, 'reload schema';
