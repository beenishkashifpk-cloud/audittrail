-- ============================================================================
-- AuditTrail Migration 0001: Core Schema, Configurable Policies, RLS & Storage
-- Evolves Rida Hassan's initial PostGIS/trigger foundation (origin/rida-database)
-- and remediates all Chunk 0 critical security & isolation findings.
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 3. Profiles (linked 1:1 to Supabase auth.users)
-- SECURITY: account_role is never trusted from client signup metadata and
-- cannot be escalated by authenticated users via UPDATE.
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 1),
  email TEXT NOT NULL UNIQUE,
  account_role TEXT NOT NULL DEFAULT 'member' CHECK (account_role IN ('member', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_profiles_updated_at ON public.profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent client-side privilege escalation on profiles UPDATE
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'authenticated' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Cannot change profile id';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Cannot directly modify profile email';
    END IF;
    IF NEW.account_role IS DISTINCT FROM OLD.account_role THEN
      RAISE EXCEPTION 'Cannot modify account_role';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Auto-create safe profile on Supabase Auth signup (ignores client-supplied role!)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, account_role)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      split_part(NEW.email, '@', 1)
    ),
    NEW.email,
    'member'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Projects
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  code TEXT CHECK (code IS NULL OR char_length(trim(code)) >= 1),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_created_by ON public.projects(created_by);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects(status);

DROP TRIGGER IF EXISTS set_projects_updated_at ON public.projects;
CREATE TRIGGER set_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Project Policies (Configurable business rules; unconfirmed rules stay NULL & enforcement disabled)
CREATE TABLE IF NOT EXISTS public.project_policies (
  project_id UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE RESTRICT,

  -- Penalty settings (UNCONFIRMED: disabled by default until team confirms rules)
  penalty_enforcement_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  penalty_currency TEXT CHECK (penalty_currency IS NULL OR char_length(trim(penalty_currency)) BETWEEN 1 AND 10),
  penalty_rate_per_day NUMERIC(12, 2) CHECK (penalty_rate_per_day IS NULL OR penalty_rate_per_day >= 0),
  penalty_max_cap NUMERIC(12, 2) CHECK (penalty_max_cap IS NULL OR penalty_max_cap >= 0),
  penalty_binding BOOLEAN NOT NULL DEFAULT FALSE,

  -- Weather exemption settings (UNCONFIRMED: safe manual_review fallback)
  rain_weather_variable TEXT CHECK (rain_weather_variable IS NULL OR rain_weather_variable IN ('precipitation_sum', 'rain_sum')),
  rain_threshold_mm NUMERIC(6, 2) CHECK (rain_threshold_mm IS NULL OR rain_threshold_mm >= 0),
  weather_archive_lag_policy TEXT NOT NULL DEFAULT 'manual_review'
    CHECK (weather_archive_lag_policy IN ('manual_review', 'provisional_forecast')),

  -- Deadline & resubmission semantics (UNCONFIRMED)
  deadline_day_mode TEXT CHECK (deadline_day_mode IS NULL OR deadline_day_mode IN ('calendar_days', 'working_days')),
  grace_period_hours INTEGER CHECK (grace_period_hours IS NULL OR grace_period_hours >= 0),
  resubmission_clock_policy TEXT CHECK (resubmission_clock_policy IS NULL OR resubmission_clock_policy IN ('first_submission', 'final_approved_submission')),
  max_resubmissions INTEGER CHECK (max_resubmissions IS NULL OR max_resubmissions >= 0),
  max_photos_per_submission INTEGER NOT NULL DEFAULT 1 CHECK (max_photos_per_submission >= 1 AND max_photos_per_submission <= 10),

  -- GPS & duplicate settings (UNCONFIRMED thresholds stay NULL)
  default_site_radius_meters NUMERIC(10, 2) CHECK (default_site_radius_meters IS NULL OR default_site_radius_meters > 0),
  max_acceptable_gps_accuracy_meters NUMERIC(10, 2) CHECK (max_acceptable_gps_accuracy_meters IS NULL OR max_acceptable_gps_accuracy_meters > 0),
  gps_borderline_band_meters NUMERIC(10, 2) CHECK (gps_borderline_band_meters IS NULL OR gps_borderline_band_meters >= 0),
  duplicate_check_scope TEXT NOT NULL DEFAULT 'project' CHECK (duplicate_check_scope IN ('project', 'global')),
  phash_hamming_threshold INTEGER CHECK (phash_hamming_threshold IS NULL OR (phash_hamming_threshold >= 0 AND phash_hamming_threshold <= 64)),

  -- Security & Client privacy defaults (least privilege)
  allow_manager_self_approval BOOLEAN NOT NULL DEFAULT FALSE,
  client_can_view_gps BOOLEAN NOT NULL DEFAULT FALSE,
  client_can_view_duplicate_flags BOOLEAN NOT NULL DEFAULT FALSE,
  client_can_view_penalties BOOLEAN NOT NULL DEFAULT FALSE,
  client_can_comment BOOLEAN NOT NULL DEFAULT FALSE,
  retention_days INTEGER CHECK (retention_days IS NULL OR retention_days > 0),

  updated_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_project_policies_updated_at ON public.project_policies;
CREATE TRIGGER set_project_policies_updated_at
  BEFORE UPDATE ON public.project_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Project Members (project-scoped authorization)
CREATE TABLE IF NOT EXISTS public.project_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('manager', 'worker', 'client')),
  added_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_project_members_lookup ON public.project_members(project_id, user_id, role);
CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON public.project_members(user_id);

-- 7. Sites (PostGIS GEOGRAPHY point + explicit radius + IANA timezone)
CREATE TABLE IF NOT EXISTS public.sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  address TEXT,
  notes TEXT,
  -- PostGIS geography point: ST_MakePoint(longitude, latitude) in SRID 4326
  location GEOGRAPHY(POINT, 4326) NOT NULL,
  radius_meters NUMERIC(10, 2) NOT NULL CHECK (radius_meters > 0 AND radius_meters <= 50000),
  timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (char_length(trim(timezone)) >= 3),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sites_project_id ON public.sites(project_id);
CREATE INDEX IF NOT EXISTS idx_sites_location ON public.sites USING GIST (location);

DROP TRIGGER IF EXISTS set_sites_updated_at ON public.sites;
CREATE TRIGGER set_sites_updated_at
  BEFORE UPDATE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. Site Coordinate & Radius Change History
CREATE TABLE IF NOT EXISTS public.site_coordinate_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID NOT NULL REFERENCES public.sites(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  old_location GEOGRAPHY(POINT, 4326) NOT NULL,
  new_location GEOGRAPHY(POINT, 4326) NOT NULL,
  old_radius_meters NUMERIC(10, 2) NOT NULL,
  new_radius_meters NUMERIC(10, 2) NOT NULL,
  changed_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_site_coord_history_site_id ON public.site_coordinate_history(site_id, changed_at DESC);

CREATE OR REPLACE FUNCTION public.log_site_coordinate_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF (OLD.location::geometry IS DISTINCT FROM NEW.location::geometry)
     OR (OLD.radius_meters IS DISTINCT FROM NEW.radius_meters) THEN
    INSERT INTO public.site_coordinate_history (
      site_id, project_id, old_location, new_location,
      old_radius_meters, new_radius_meters, changed_by
    ) VALUES (
      NEW.id, NEW.project_id, OLD.location, NEW.location,
      OLD.radius_meters, NEW.radius_meters, auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_site_coordinate_change ON public.sites;
CREATE TRIGGER trg_log_site_coordinate_change
  AFTER UPDATE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.log_site_coordinate_change();

-- 9. Milestones
CREATE TABLE IF NOT EXISTS public.milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  site_id UUID NOT NULL REFERENCES public.sites(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2),
  description TEXT,
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'submitted', 'approved', 'rejected')),
  submission_count INTEGER NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
  approved_submission_id UUID,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_milestones_project_status ON public.milestones(project_id, status);
CREATE INDEX IF NOT EXISTS idx_milestones_site_id ON public.milestones(site_id);
CREATE INDEX IF NOT EXISTS idx_milestones_due_at ON public.milestones(due_at);

DROP TRIGGER IF EXISTS set_milestones_updated_at ON public.milestones;
CREATE TRIGGER set_milestones_updated_at
  BEFORE UPDATE ON public.milestones
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Ensure milestone.site_id belongs to milestone.project_id
CREATE OR REPLACE FUNCTION public.ensure_milestone_site_project()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_site_project_id UUID;
BEGIN
  SELECT project_id INTO v_site_project_id FROM public.sites WHERE id = NEW.site_id;
  IF v_site_project_id IS NULL OR v_site_project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'Site does not belong to the specified project';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_milestone_site_project ON public.milestones;
CREATE TRIGGER trg_ensure_milestone_site_project
  BEFORE INSERT OR UPDATE ON public.milestones
  FOR EACH ROW EXECUTE FUNCTION public.ensure_milestone_site_project();

-- Prevent direct PostgREST bypassing of transactional status transitions, history & row locking
CREATE OR REPLACE FUNCTION public.prevent_direct_milestone_status_tampering()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'authenticated' THEN
    IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
      RAISE EXCEPTION 'Cannot move milestone across projects';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.submission_count IS DISTINCT FROM OLD.submission_count
       OR NEW.approved_submission_id IS DISTINCT FROM OLD.approved_submission_id
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.review_notes IS DISTINCT FROM OLD.review_notes THEN
      RAISE EXCEPTION 'Milestone review status transitions must use the transactional server workflow';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_direct_milestone_status_tampering ON public.milestones;
CREATE TRIGGER trg_prevent_direct_milestone_status_tampering
  BEFORE UPDATE ON public.milestones
  FOR EACH ROW EXECUTE FUNCTION public.prevent_direct_milestone_status_tampering();

-- 10. Milestone Assignments (explicit worker-to-milestone authorization)
CREATE TABLE IF NOT EXISTS public.milestone_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL REFERENCES public.milestones(id) ON DELETE RESTRICT,
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  assigned_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (milestone_id, worker_id)
);

CREATE INDEX IF NOT EXISTS idx_milestone_assignments_worker ON public.milestone_assignments(worker_id, status);
CREATE INDEX IF NOT EXISTS idx_milestone_assignments_milestone ON public.milestone_assignments(milestone_id, status);

DROP TRIGGER IF EXISTS set_milestone_assignments_updated_at ON public.milestone_assignments;
CREATE TRIGGER set_milestone_assignments_updated_at
  BEFORE UPDATE ON public.milestone_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.ensure_assignment_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_milestone_project_id UUID;
  v_is_worker BOOLEAN;
BEGIN
  SELECT project_id INTO v_milestone_project_id FROM public.milestones WHERE id = NEW.milestone_id;
  IF v_milestone_project_id IS NULL OR v_milestone_project_id <> NEW.project_id THEN
    RAISE EXCEPTION 'Milestone does not belong to the specified project';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = NEW.project_id AND user_id = NEW.worker_id AND role = 'worker'
  ) INTO v_is_worker;

  IF NOT v_is_worker THEN
    RAISE EXCEPTION 'Assigned user must be a worker member of the project';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_assignment_integrity ON public.milestone_assignments;
CREATE TRIGGER trg_ensure_assignment_integrity
  BEFORE INSERT OR UPDATE ON public.milestone_assignments
  FOR EACH ROW EXECUTE FUNCTION public.ensure_assignment_integrity();

-- 11. Submissions (Evidence records + server-computed PostGIS, SHA-256 & 64-bit BIGINT pHash)
CREATE TABLE IF NOT EXISTS public.submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL REFERENCES public.milestones(id) ON DELETE RESTRICT,
  worker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  image_width INTEGER NOT NULL CHECK (image_width > 0),
  image_height INTEGER NOT NULL CHECK (image_height > 0),

  -- Evidence timestamps: client captured_at is a spoofable signal; received_at is server time
  captured_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Server-computed PostGIS location signals
  captured_location GEOGRAPHY(POINT, 4326),
  gps_accuracy_meters NUMERIC(10, 2) CHECK (gps_accuracy_meters IS NULL OR gps_accuracy_meters >= 0),
  distance_from_site_meters NUMERIC(10, 2) CHECK (distance_from_site_meters IS NULL OR distance_from_site_meters >= 0),
  location_status TEXT NOT NULL
    CHECK (location_status IN ('inside', 'borderline', 'outside', 'poor_accuracy', 'unavailable', 'manual_review')),

  -- Server-computed duplicate detection signals
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  phash BIGINT,
  phash_version TEXT NOT NULL DEFAULT 'dct64-v1',
  duplicate_status TEXT NOT NULL DEFAULT 'none'
    CHECK (duplicate_status IN ('none', 'exact_match', 'similar_match')),
  duplicate_match_submission_id UUID REFERENCES public.submissions(id) ON DELETE SET NULL,
  duplicate_hamming_distance INTEGER
    CHECK (duplicate_hamming_distance IS NULL OR (duplicate_hamming_distance >= 0 AND duplicate_hamming_distance <= 64)),

  review_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (review_status IN ('pending_review', 'approved', 'rejected', 'superseded')),
  worker_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (milestone_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_submissions_milestone ON public.submissions(milestone_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_project_review ON public.submissions(project_id, review_status);
CREATE INDEX IF NOT EXISTS idx_submissions_worker ON public.submissions(worker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_project_sha256 ON public.submissions(project_id, sha256);
CREATE INDEX IF NOT EXISTS idx_submissions_sha256 ON public.submissions(sha256);

-- Add FK from milestones.approved_submission_id -> submissions.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_milestones_approved_submission'
  ) THEN
    ALTER TABLE public.milestones
      ADD CONSTRAINT fk_milestones_approved_submission
      FOREIGN KEY (approved_submission_id) REFERENCES public.submissions(id) ON DELETE RESTRICT;
  END IF;
END;
$$;

-- 12. Milestone Status History (append-only ordinary event log)
CREATE TABLE IF NOT EXISTS public.milestone_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL REFERENCES public.milestones(id) ON DELETE RESTRICT,
  submission_id UUID REFERENCES public.submissions(id) ON DELETE RESTRICT,
  old_status TEXT CHECK (old_status IS NULL OR old_status IN ('pending', 'submitted', 'approved', 'rejected')),
  new_status TEXT NOT NULL CHECK (new_status IN ('pending', 'submitted', 'approved', 'rejected')),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason TEXT,
  idempotency_key TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_milestone_history_milestone ON public.milestone_status_history(milestone_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_milestone_history_project ON public.milestone_status_history(project_id, created_at DESC);

-- 13. Weather Records (cached Open-Meteo lookups per site & local calendar date)
CREATE TABLE IF NOT EXISTS public.weather_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID NOT NULL REFERENCES public.sites(id) ON DELETE RESTRICT,
  local_date DATE NOT NULL,
  timezone TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'open-meteo',
  data_source TEXT NOT NULL CHECK (data_source IN ('era5_archive', 'forecast_past_days', 'unavailable')),
  weather_variable TEXT,
  rainfall_mm NUMERIC(8, 2),
  fetch_status TEXT NOT NULL CHECK (fetch_status IN ('success', 'pending_archive', 'failed')),
  raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (site_id, local_date, provider)
);

CREATE INDEX IF NOT EXISTS idx_weather_records_site_date ON public.weather_records(site_id, local_date DESC);

-- 14. Penalty Assessments (transparent calculation breakdown + authorized manual override)
CREATE TABLE IF NOT EXISTS public.penalty_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL UNIQUE REFERENCES public.milestones(id) ON DELETE RESTRICT,
  enforcement_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'disabled_unconfirmed'
    CHECK (status IN ('disabled_unconfirmed', 'computed', 'manual_review_required', 'overridden')),
  total_late_days INTEGER NOT NULL DEFAULT 0 CHECK (total_late_days >= 0),
  rain_exempt_days INTEGER NOT NULL DEFAULT 0 CHECK (rain_exempt_days >= 0),
  manual_review_days INTEGER NOT NULL DEFAULT 0 CHECK (manual_review_days >= 0),
  chargeable_days INTEGER NOT NULL DEFAULT 0 CHECK (chargeable_days >= 0),
  rate_per_day_snapshot NUMERIC(12, 2),
  currency_snapshot TEXT,
  computed_amount NUMERIC(12, 2) CHECK (computed_amount IS NULL OR computed_amount >= 0),
  override_amount NUMERIC(12, 2) CHECK (override_amount IS NULL OR override_amount >= 0),
  override_reason TEXT,
  overridden_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_penalty_assessments_project ON public.penalty_assessments(project_id);

DROP TRIGGER IF EXISTS set_penalty_assessments_updated_at ON public.penalty_assessments;
CREATE TRIGGER set_penalty_assessments_updated_at
  BEFORE UPDATE ON public.penalty_assessments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 15. Decoupled Notifications Log (never rolls back committed milestone decisions)
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID REFERENCES public.milestones(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'sent', 'failed', 'skipped_demo')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  provider_message_id TEXT,
  last_error TEXT,
  last_attempt_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_project_status ON public.notifications(project_id, delivery_status, created_at DESC);

DROP TRIGGER IF EXISTS set_notifications_updated_at ON public.notifications;
CREATE TRIGGER set_notifications_updated_at
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 16. Idempotency Keys (scoped per actor + operation)
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  operation TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  UNIQUE (actor_id, operation, key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires_at ON public.idempotency_keys(expires_at);

-- 17. Lightweight PostgreSQL Rate Limit Events (zero external Redis dependency)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  id BIGSERIAL PRIMARY KEY,
  actor_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_lookup ON public.api_rate_limits(actor_key, endpoint, created_at DESC);

-- ============================================================================
-- SECURITY DEFINER Authorization Helpers (prevent RLS infinite recursion)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = p_project_id AND user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.has_project_role(p_project_id UUID, p_user_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = p_project_id
      AND user_id = p_user_id
      AND role = ANY(p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_worker(p_milestone_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.milestone_assignments
    WHERE milestone_id = p_milestone_id
      AND worker_id = p_user_id
      AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(p_target_user_id UUID, p_viewer_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_target_user_id = p_viewer_id
  OR EXISTS (
    SELECT 1
    FROM public.project_members mgr
    JOIN public.project_members member
      ON member.project_id = mgr.project_id
    WHERE mgr.user_id = p_viewer_id
      AND mgr.role = 'manager'
      AND member.user_id = p_target_user_id
  );
$$;

-- ============================================================================
-- Row Level Security (Enabled on EVERY public table)
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_coordinate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.milestone_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.milestone_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.penalty_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

-- Profiles: own profile + managers can view members of their own projects (Clients cannot harvest emails)
CREATE POLICY "profiles_select_scoped"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.can_view_profile(id, auth.uid()));

CREATE POLICY "profiles_update_own_safe"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Projects: members only; managers update their own projects; creation goes through create_project_with_owner RPC
CREATE POLICY "projects_select_members"
  ON public.projects FOR SELECT TO authenticated
  USING (public.is_project_member(id, auth.uid()));

CREATE POLICY "projects_update_managers"
  ON public.projects FOR UPDATE TO authenticated
  USING (public.has_project_role(id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(id, auth.uid(), ARRAY['manager']));

-- Project Policies: members read; only project managers update
CREATE POLICY "project_policies_select_members"
  ON public.project_policies FOR SELECT TO authenticated
  USING (public.is_project_member(project_id, auth.uid()));

CREATE POLICY "project_policies_update_managers"
  ON public.project_policies FOR UPDATE TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Project Members: own row or project managers manage membership
CREATE POLICY "project_members_select_scoped"
  ON public.project_members FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
  );

CREATE POLICY "project_members_insert_managers"
  ON public.project_members FOR INSERT TO authenticated
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND added_by = auth.uid()
  );

CREATE POLICY "project_members_update_managers"
  ON public.project_members FOR UPDATE TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

CREATE POLICY "project_members_delete_managers"
  ON public.project_members FOR DELETE TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND user_id <> auth.uid()
  );

-- Sites: project members read; only project managers create/edit
CREATE POLICY "sites_select_members"
  ON public.sites FOR SELECT TO authenticated
  USING (public.is_project_member(project_id, auth.uid()));

CREATE POLICY "sites_insert_managers"
  ON public.sites FOR INSERT TO authenticated
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND created_by = auth.uid()
  );

CREATE POLICY "sites_update_managers"
  ON public.sites FOR UPDATE TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Site Coordinate History: managers of that project read only (append-only via trigger)
CREATE POLICY "site_coord_history_select_managers"
  ON public.site_coordinate_history FOR SELECT TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Milestones: Managers & Clients see project milestones; Workers see ONLY assigned milestones
-- SECURITY: Workers have ZERO UPDATE permission on milestones!
CREATE POLICY "milestones_select_scoped"
  ON public.milestones FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager', 'client'])
    OR public.is_assigned_worker(id, auth.uid())
  );

CREATE POLICY "milestones_insert_managers"
  ON public.milestones FOR INSERT TO authenticated
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND created_by = auth.uid()
  );

-- Managers may edit milestone metadata (title/description/due_at); status decisions use transactional RPC
CREATE POLICY "milestones_update_managers"
  ON public.milestones FOR UPDATE TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Milestone Assignments: Managers manage; Workers see only their own assignments
CREATE POLICY "milestone_assignments_select_scoped"
  ON public.milestone_assignments FOR SELECT TO authenticated
  USING (
    worker_id = auth.uid()
    OR public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
  );

CREATE POLICY "milestone_assignments_insert_managers"
  ON public.milestone_assignments FOR INSERT TO authenticated
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND assigned_by = auth.uid()
  );

CREATE POLICY "milestone_assignments_update_managers"
  ON public.milestone_assignments FOR UPDATE TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
  WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Submissions:
-- SECURITY: Direct client INSERT/UPDATE/DELETE is DENIED! Server Route Handler validates bytes,
-- PostGIS distance, SHA-256, and pHash before inserting via privileged server path.
-- Clients are DENIED direct SELECT on raw submissions (which contain worker GPS & duplicate signals);
-- Clients read approved evidence ONLY via public.get_client_approved_evidence() RPC which honors policy flags!
CREATE POLICY "submissions_select_managers_and_own_worker"
  ON public.submissions FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    OR (worker_id = auth.uid() AND public.is_project_member(project_id, auth.uid()))
  );

-- Milestone Status History: append-only; Managers see project history; Workers see assigned milestone history
CREATE POLICY "milestone_history_select_scoped"
  ON public.milestone_status_history FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    OR public.is_assigned_worker(milestone_id, auth.uid())
  );

-- Weather Records: Managers of the site's project can view cached weather records
CREATE POLICY "weather_records_select_managers"
  ON public.weather_records FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weather_records.site_id
        AND public.has_project_role(s.project_id, auth.uid(), ARRAY['manager'])
    )
  );

-- Penalty Assessments: Managers read; Clients read ONLY if project_policies.client_can_view_penalties = TRUE
CREATE POLICY "penalty_assessments_select_scoped"
  ON public.penalty_assessments FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    OR (
      public.has_project_role(project_id, auth.uid(), ARRAY['client'])
      AND EXISTS (
        SELECT 1 FROM public.project_policies pp
        WHERE pp.project_id = penalty_assessments.project_id
          AND pp.client_can_view_penalties = TRUE
      )
    )
  );

-- Notifications: Managers of that project can inspect delivery status & trigger retries
CREATE POLICY "notifications_select_managers"
  ON public.notifications FOR SELECT TO authenticated
  USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));

-- Idempotency Keys & API Rate Limits: server-only (no direct client access policies)

-- ============================================================================
-- Private Supabase Storage Bucket ("evidence")
-- Objects are written and signed server-side after authorization & validation.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'evidence',
  'evidence',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Explicitly ensure no anonymous/public SELECT policy exists on 'evidence' bucket.
-- Authenticated access is mediated exclusively via server-minted short-lived signed URLs.
