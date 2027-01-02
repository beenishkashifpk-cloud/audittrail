-- ============================================================================
-- AuditTrail Migration 0015: AI Evidence Inspector (`ai_evidence_analyses`)
--
-- Adds isolated, Manager-only, immutable visual-evidence analysis records
-- supporting decision-support AI inspection (NEVER auto-approves, auto-rejects,
-- verifies GPS authenticity, identifies workers, or calculates penalties).
--
-- Target: Staging/Preview FIRST (`ipsqjdyceqdxirsxgsbj`). Do NOT run on
-- Production until Staging verification passes and explicit approval is given.
-- Purely additive / idempotent (does NOT modify `public.submissions`).
-- PostgreSQL 16 & 17 compatible.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ai_evidence_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.submissions(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL REFERENCES public.milestones(id) ON DELETE RESTRICT,
  run_number INTEGER NOT NULL CHECK (run_number >= 1),
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  supersedes_analysis_id UUID REFERENCES public.ai_evidence_analyses(id) ON DELETE RESTRICT,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  trigger_source TEXT NOT NULL DEFAULT 'manager_manual'
    CHECK (trigger_source IN ('manager_manual', 'auto_post_submit')),

  provider TEXT NOT NULL DEFAULT 'cloudflare_workers_ai'
    CHECK (provider IN ('cloudflare_workers_ai')),
  model_id TEXT NOT NULL CHECK (
    model_id IN (
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/meta/llama-3.2-11b-vision-instruct'
    )
  ),
  prompt_version TEXT NOT NULL DEFAULT 'inspector-v1'
    CHECK (char_length(trim(prompt_version)) BETWEEN 1 AND 64),
  input_sha256 TEXT NOT NULL CHECK (input_sha256 ~ '^[a-f0-9]{64}$'),

  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'quota_limited')),
  result JSONB,
  attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 0 AND attempt_count <= 5),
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

  UNIQUE (submission_id, run_number),
  CONSTRAINT chk_ai_completed_has_result CHECK (status <> 'completed' OR result IS NOT NULL)
);

-- At most ONE active queued/processing job per submission (eliminates concurrent races)
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_analyses_one_active
  ON public.ai_evidence_analyses (submission_id)
  WHERE status IN ('queued', 'processing');

CREATE INDEX IF NOT EXISTS idx_ai_analyses_submission_created
  ON public.ai_evidence_analyses (submission_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_analyses_project_status
  ON public.ai_evidence_analyses (project_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_analyses_daily_quota
  ON public.ai_evidence_analyses (created_at DESC)
  WHERE status IN ('processing', 'completed', 'failed');

CREATE INDEX IF NOT EXISTS idx_ai_analyses_fingerprint_cache
  ON public.ai_evidence_analyses (provider, model_id, input_sha256)
  WHERE status = 'completed';

DROP TRIGGER IF EXISTS set_ai_evidence_analyses_updated_at ON public.ai_evidence_analyses;
CREATE TRIGGER set_ai_evidence_analyses_updated_at
  BEFORE UPDATE ON public.ai_evidence_analyses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Composite integrity trigger: project_id & milestone_id must match submissions row
CREATE OR REPLACE FUNCTION public.ensure_ai_analysis_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub RECORD;
BEGIN
  SELECT project_id, milestone_id
  INTO v_sub
  FROM public.submissions
  WHERE id = NEW.submission_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced submission % does not exist', NEW.submission_id;
  END IF;

  IF NEW.project_id <> v_sub.project_id OR NEW.milestone_id <> v_sub.milestone_id THEN
    RAISE EXCEPTION 'AI analysis project/milestone must match the referenced submission';
  END IF;

  IF NEW.supersedes_analysis_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.ai_evidence_analyses prev
      WHERE prev.id = NEW.supersedes_analysis_id
        AND prev.submission_id = NEW.submission_id
    ) THEN
      RAISE EXCEPTION 'supersedes_analysis_id must belong to the same submission';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_ai_analysis_integrity ON public.ai_evidence_analyses;
CREATE TRIGGER trg_ensure_ai_analysis_integrity
  BEFORE INSERT OR UPDATE ON public.ai_evidence_analyses
  FOR EACH ROW EXECUTE FUNCTION public.ensure_ai_analysis_integrity();

-- Immutability trigger: once an analysis is completed, findings/provenance cannot be altered
-- (only `is_current` may flip to FALSE when a newer run completes).
CREATE OR REPLACE FUNCTION public.prevent_completed_ai_analysis_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'completed' THEN
      RAISE EXCEPTION 'Completed AI analysis records are immutable and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'completed' THEN
    IF NEW.submission_id IS DISTINCT FROM OLD.submission_id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.milestone_id IS DISTINCT FROM OLD.milestone_id
       OR NEW.run_number IS DISTINCT FROM OLD.run_number
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.model_id IS DISTINCT FROM OLD.model_id
       OR NEW.prompt_version IS DISTINCT FROM OLD.prompt_version
       OR NEW.input_sha256 IS DISTINCT FROM OLD.input_sha256
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.result IS DISTINCT FROM OLD.result
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'Completed AI analysis records are immutable; insert a new run instead';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_completed_ai_analysis_mutation ON public.ai_evidence_analyses;
CREATE TRIGGER trg_prevent_completed_ai_analysis_mutation
  BEFORE UPDATE OR DELETE ON public.ai_evidence_analyses
  FOR EACH ROW EXECUTE FUNCTION public.prevent_completed_ai_analysis_mutation();

-- ============================================================================
-- Row Level Security (strict Manager-only SELECT; server-only writes)
-- ============================================================================

ALTER TABLE public.ai_evidence_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_analyses_select_managers" ON public.ai_evidence_analyses;
CREATE POLICY "ai_analyses_select_managers"
  ON public.ai_evidence_analyses
  FOR SELECT
  TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Zero INSERT / UPDATE / DELETE policies for authenticated or anon.
-- Zero SELECT access for Clients, Workers, or anonymous callers.

-- Explicit least-privilege table & trigger function ACLs (matching 0011 & 0012)
REVOKE ALL ON TABLE public.ai_evidence_analyses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_evidence_analyses TO authenticated;
GRANT ALL ON TABLE public.ai_evidence_analyses TO service_role;

REVOKE ALL ON FUNCTION public.ensure_ai_analysis_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_completed_ai_analysis_mutation() FROM PUBLIC, anon, authenticated;
