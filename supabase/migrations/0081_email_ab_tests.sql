-- Email A/B tests: parent experiment + per-recipient assignments + emails linkage.
-- Idempotent. Apply manually (Abhishek); do not auto-run on live from this PR.

-- 1. Parent test
CREATE TABLE IF NOT EXISTS public.email_ab_tests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES public.tenants(id),
  name                text NOT NULL,
  status              text NOT NULL DEFAULT 'draft'
                      CHECK (status IN (
                        'draft', 'test_approved', 'sending', 'running', 'stopped',
                        'winner_selected', 'winner_approved', 'completed', 'failed'
                      )),
  subject_a           text NOT NULL,
  body_a              text NOT NULL,
  subject_b           text NOT NULL,
  body_b              text NOT NULL,
  percent_a           integer NOT NULL DEFAULT 50
                      CHECK (percent_a >= 0 AND percent_a <= 100),
  holdout_pct         integer NOT NULL DEFAULT 20
                      CHECK (holdout_pct >= 0 AND holdout_pct <= 100),
  primary_metric      text NOT NULL DEFAULT 'reply_rate',
  winner              text CHECK (winner IS NULL OR winner IN ('A', 'B')),
  test_approved_at    timestamptz,
  test_approved_by    text,
  winner_approved_at  timestamptz,
  winner_approved_by  text,
  stop_requested_at   timestamptz,
  started_at          timestamptz,
  stopped_at          timestamptz,
  completed_at        timestamptz,
  created_by          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_ab_tests_tenant_idx
  ON public.email_ab_tests (tenant_id, created_at DESC);

-- 2. One row per recipient
CREATE TABLE IF NOT EXISTS public.email_ab_assignments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id),
  ab_test_id    uuid NOT NULL REFERENCES public.email_ab_tests(id) ON DELETE CASCADE,
  email         text NOT NULL CHECK (email = lower(email)),
  contact_id    uuid,
  company_id    uuid,
  variant       text CHECK (variant IS NULL OR variant IN ('A', 'B')),
  wave          text NOT NULL CHECK (wave IN ('test', 'holdout')),
  status        text NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued', 'sending', 'sent', 'skipped', 'failed', 'cancelled')),
  email_id      uuid REFERENCES public.emails(id) ON DELETE SET NULL,
  skip_reason   text,
  claimed_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ab_test_id, email)
);

CREATE INDEX IF NOT EXISTS email_ab_assignments_wave_status_idx
  ON public.email_ab_assignments (ab_test_id, wave, status);

CREATE INDEX IF NOT EXISTS email_ab_assignments_email_id_idx
  ON public.email_ab_assignments (email_id)
  WHERE email_id IS NOT NULL;

-- 3. Link outreach emails to the test
ALTER TABLE public.emails
  ADD COLUMN IF NOT EXISTS ab_test_id uuid REFERENCES public.email_ab_tests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ab_variant text;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'emails_ab_variant_check'
  ) THEN
    ALTER TABLE public.emails
      ADD CONSTRAINT emails_ab_variant_check
      CHECK (ab_variant IS NULL OR ab_variant IN ('A', 'B'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS emails_ab_test_variant_idx
  ON public.emails (ab_test_id, ab_variant)
  WHERE ab_test_id IS NOT NULL;

-- 4. RLS
ALTER TABLE public.email_ab_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_ab_assignments ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'email_ab_tests' AND policyname = 'service_role_all'
  ) THEN
    CREATE POLICY "service_role_all" ON public.email_ab_tests FOR ALL TO service_role USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'email_ab_assignments' AND policyname = 'service_role_all'
  ) THEN
    CREATE POLICY "service_role_all" ON public.email_ab_assignments FOR ALL TO service_role USING (true);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
