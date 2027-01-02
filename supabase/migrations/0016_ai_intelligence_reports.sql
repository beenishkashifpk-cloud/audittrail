-- ============================================================================
-- AuditTrail Migration 0016: Manager AI Intelligence Reports (`ai_intelligence_reports`)
--
-- Adds isolated, Manager-only, RLS-protected caching and auditability for
-- AI Project Progress & Delay Briefs and Weekly Project Reports.
-- Supports fail-safe on-demand generation with strict zero-PII snapshots.
-- Purely additive / idempotent. PostgreSQL 16 & 17 compatible.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_intelligence_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  report_type TEXT NOT NULL CHECK (report_type IN ('project_brief', 'weekly_report')),
  period_key TEXT NOT NULL CHECK (char_length(trim(period_key)) BETWEEN 1 AND 64),
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  run_number INTEGER NOT NULL CHECK (run_number >= 1),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,

  provider TEXT NOT NULL DEFAULT 'cloudflare_workers_ai'
    CHECK (provider IN ('cloudflare_workers_ai')),
  model_id TEXT NOT NULL CHECK (
    model_id IN (
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/meta/llama-3.2-11b-vision-instruct'
    )
  ),
  prompt_version TEXT NOT NULL DEFAULT 'intelligence-v1'
    CHECK (char_length(trim(prompt_version)) BETWEEN 1 AND 64),
  input_sha256 TEXT NOT NULL CHECK (input_sha256 ~ '^[a-f0-9]{64}$'),

  deterministic_snapshot JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed', 'quota_limited')),
  result JSONB,
  error_code TEXT CHECK (error_code IS NULL OR char_length(error_code) <= 64),

  input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0),
  reasoning_tokens INTEGER CHECK (reasoning_tokens IS NULL OR reasoning_tokens >= 0),
  measured_neurons NUMERIC(12, 4) CHECK (measured_neurons IS NULL OR measured_neurons >= 0),
  estimated_neurons NUMERIC(12, 4) CHECK (estimated_neurons IS NULL OR estimated_neurons >= 0),
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),

  lease_expires_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (project_id, report_type, period_key, run_number),
  CONSTRAINT chk_ai_intel_completed_has_result CHECK (status <> 'completed' OR result IS NOT NULL)
);

-- At most ONE concurrent processing run per project + report type + period window
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_intel_one_active
  ON public.ai_intelligence_reports (project_id, report_type, period_key)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS idx_ai_intel_project_type_created
  ON public.ai_intelligence_reports (project_id, report_type, period_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_intel_cache
  ON public.ai_intelligence_reports (project_id, report_type, period_key, provider, model_id, input_sha256)
  WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_ai_intel_daily_quota
  ON public.ai_intelligence_reports (created_at DESC)
  WHERE status IN ('processing', 'completed', 'failed');

DROP TRIGGER IF EXISTS set_ai_intelligence_reports_updated_at ON public.ai_intelligence_reports;
CREATE TRIGGER set_ai_intelligence_reports_updated_at
  BEFORE UPDATE ON public.ai_intelligence_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Immutability trigger: completed intelligence reports cannot be tampered with or deleted
-- (only `is_current` may flip to FALSE when a newer run completes).
CREATE OR REPLACE FUNCTION public.prevent_completed_ai_report_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'completed' THEN
      RAISE EXCEPTION 'Completed AI intelligence reports are immutable and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'completed' THEN
    IF NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.report_type IS DISTINCT FROM OLD.report_type
       OR NEW.period_key IS DISTINCT FROM OLD.period_key
       OR NEW.run_number IS DISTINCT FROM OLD.run_number
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.model_id IS DISTINCT FROM OLD.model_id
       OR NEW.prompt_version IS DISTINCT FROM OLD.prompt_version
       OR NEW.input_sha256 IS DISTINCT FROM OLD.input_sha256
       OR NEW.deterministic_snapshot IS DISTINCT FROM OLD.deterministic_snapshot
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.result IS DISTINCT FROM OLD.result
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'Completed AI intelligence reports are immutable; create a new run instead';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_completed_ai_report_mutation ON public.ai_intelligence_reports;
CREATE TRIGGER trg_prevent_completed_ai_report_mutation
  BEFORE UPDATE OR DELETE ON public.ai_intelligence_reports
  FOR EACH ROW EXECUTE FUNCTION public.prevent_completed_ai_report_mutation();

-- ============================================================================
-- Row Level Security (strict Manager-only SELECT; server-only writes)
-- ============================================================================

ALTER TABLE public.ai_intelligence_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_intel_reports_select_managers" ON public.ai_intelligence_reports;
CREATE POLICY "ai_intel_reports_select_managers"
  ON public.ai_intelligence_reports
  FOR SELECT
  TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Zero INSERT / UPDATE / DELETE policies for authenticated or anon.
-- Zero SELECT access for Clients, Workers, or anonymous callers.

REVOKE ALL ON TABLE public.ai_intelligence_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_intelligence_reports TO authenticated;
GRANT ALL ON TABLE public.ai_intelligence_reports TO service_role;

REVOKE ALL ON FUNCTION public.prevent_completed_ai_report_mutation() FROM PUBLIC, anon, authenticated;
