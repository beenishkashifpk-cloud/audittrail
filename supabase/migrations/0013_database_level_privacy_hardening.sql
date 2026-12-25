-- ============================================================================
-- AuditTrail Migration 0013: Database-Level Privacy Hardening for Client & Worker Reads
--
-- Remediates direct PostgREST exposures remaining after 0001-0012:
--   1. `public.milestones` (`milestones_select_scoped` previously permitted
--      `'client'`), exposing `review_notes`, `reviewed_by`, `submission_count`,
--      `created_by`, internal statuses (`submitted`/`rejected`), and unapproved
--      `approved_submission_id` directly via `/rest/v1/milestones`.
--   2. `public.sites` (`sites_select_members` previously permitted all members
--      including `'client'`), exposing PostGIS `location` EWKB coordinates,
--      `radius_meters`, `notes`, and `created_by` directly via `/rest/v1/sites`
--      even when `project_policies.client_can_view_gps = FALSE`.
--   3. `public.get_project_sites(UUID)` previously returned `latitude`,
--      `longitude`, `radius_meters`, `notes`, and `created_by` unconditionally
--      to any project member, ignoring `client_can_view_gps`.
--   4. `public.project_policies` (`project_policies_select_members` previously
--      permitted all members), exposing internal rules such as
--      `phash_hamming_threshold`, `duplicate_check_scope`,
--      `allow_manager_self_approval`, and penalty settings to Clients/Workers.
--
-- Design rationale:
--   - Column-level GRANT SELECT applies per PostgreSQL role (`authenticated`),
--     not per `project_members.role`, so revoking columns would break Manager
--     and Worker queries.
--   - `security_invoker = true` views require caller SELECT on the base tables,
--     allowing Clients to bypass the view by querying `/rest/v1/milestones` or
--     `/rest/v1/sites` directly.
--   - Tightening base-table RLS + routing scoped reads through least-privilege
--     `SECURITY DEFINER` RPCs makes internal fields physically unreachable via
--     direct PostgREST calls.
--
-- Purely additive / idempotent (zero table drops, truncations, or data edits).
-- PostgreSQL 16 & 17 compatible.
-- ============================================================================

-- 1. Tighten base-table SELECT RLS policies (replace in place to avoid OR'd leftovers).

-- Milestones: managers see full rows; workers see ONLY actively assigned milestones.
-- Clients MUST use `public.get_client_project_milestones(UUID)`.
DROP POLICY IF EXISTS "milestones_select_scoped" ON public.milestones;
CREATE POLICY "milestones_select_scoped"
  ON public.milestones FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    OR public.is_assigned_worker(id, auth.uid())
  );

-- Sites: managers and workers read geofence coordinates for assigned projects.
-- Clients MUST use `public.get_project_sites(UUID)`, which enforces `client_can_view_gps`.
DROP POLICY IF EXISTS "sites_select_members" ON public.sites;
CREATE POLICY "sites_select_members"
  ON public.sites FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager', 'worker'])
  );

-- Project policies: managers only on the base table.
-- Clients MUST use `public.get_client_project_policies(UUID)`;
-- Workers MUST use `public.get_worker_project_policy(UUID)` (or `get_worker_assigned_milestones`).
DROP POLICY IF EXISTS "project_policies_select_members" ON public.project_policies;
CREATE POLICY "project_policies_select_members"
  ON public.project_policies FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
  );

-- 2. Harden `public.get_project_sites(UUID)` in place to mask coordinates, radius,
--    internal notes, and created_by for Clients according to `client_can_view_gps`.
CREATE OR REPLACE FUNCTION public.get_project_sites(p_project_id UUID)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  name TEXT,
  address TEXT,
  notes TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  radius_meters NUMERIC,
  timezone TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_is_manager_or_worker BOOLEAN;
  v_client_can_view_gps BOOLEAN;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_project_member(p_project_id, v_user_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_is_manager_or_worker := public.has_project_role(
    p_project_id,
    v_user_id,
    ARRAY['manager', 'worker']
  );

  v_client_can_view_gps := COALESCE(
    (
      SELECT pp.client_can_view_gps
      FROM public.project_policies pp
      WHERE pp.project_id = p_project_id
    ),
    FALSE
  );

  RETURN QUERY
  SELECT
    s.id,
    s.project_id,
    s.name,
    s.address,
    CASE
      WHEN v_is_manager_or_worker THEN s.notes
      ELSE NULL::TEXT
    END AS notes,
    CASE
      WHEN v_is_manager_or_worker OR v_client_can_view_gps
        THEN ST_Y(s.location::geometry)
      ELSE NULL::DOUBLE PRECISION
    END AS latitude,
    CASE
      WHEN v_is_manager_or_worker OR v_client_can_view_gps
        THEN ST_X(s.location::geometry)
      ELSE NULL::DOUBLE PRECISION
    END AS longitude,
    CASE
      WHEN v_is_manager_or_worker OR v_client_can_view_gps
        THEN s.radius_meters
      ELSE NULL::NUMERIC
    END AS radius_meters,
    s.timezone,
    CASE
      WHEN v_is_manager_or_worker THEN s.created_by
      ELSE NULL::UUID
    END AS created_by,
    s.created_at,
    s.updated_at
  FROM public.sites s
  WHERE s.project_id = p_project_id
  ORDER BY s.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_project_sites(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_sites(UUID) TO authenticated, service_role;

-- 3. Add Client-scoped milestone read RPC.
--    Physically omits `review_notes`, `reviewed_by`, `submission_count`, and
--    `created_by`, collapses non-approved statuses (`submitted`, `rejected`) to
--    `'pending'`, and nulls `approved_submission_id` / `reviewed_at` unless approved.
CREATE OR REPLACE FUNCTION public.get_client_project_milestones(p_project_id UUID)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  site_id UUID,
  title TEXT,
  description TEXT,
  due_at TIMESTAMPTZ,
  status TEXT,
  approved_submission_id UUID,
  reviewed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL
     OR NOT public.has_project_role(p_project_id, v_user_id, ARRAY['client', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.project_id,
    m.site_id,
    m.title,
    m.description,
    m.due_at,
    CASE
      WHEN m.status = 'approved' THEN 'approved'::TEXT
      ELSE 'pending'::TEXT
    END AS status,
    CASE
      WHEN m.status = 'approved' THEN m.approved_submission_id
      ELSE NULL::UUID
    END AS approved_submission_id,
    CASE
      WHEN m.status = 'approved' THEN m.reviewed_at
      ELSE NULL::TIMESTAMPTZ
    END AS reviewed_at
  FROM public.milestones m
  WHERE m.project_id = p_project_id
  ORDER BY m.due_at ASC, m.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_project_milestones(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_client_project_milestones(UUID) TO authenticated, service_role;

-- 4. Add Client-scoped project policy read RPC (visibility flags only).
CREATE OR REPLACE FUNCTION public.get_client_project_policies(p_project_id UUID)
RETURNS TABLE (
  project_id UUID,
  client_can_view_gps BOOLEAN,
  client_can_view_duplicate_flags BOOLEAN,
  client_can_view_penalties BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL
     OR NOT public.has_project_role(p_project_id, v_user_id, ARRAY['client', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    pp.project_id,
    pp.client_can_view_gps,
    pp.client_can_view_duplicate_flags,
    pp.client_can_view_penalties
  FROM public.project_policies pp
  WHERE pp.project_id = p_project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_project_policies(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_client_project_policies(UUID) TO authenticated, service_role;

-- 5. Add Worker-scoped project policy read RPC (capture/resubmission thresholds only;
--    physically omits pHash threshold, duplicate scope, self-approval, and penalty rules).
CREATE OR REPLACE FUNCTION public.get_worker_project_policy(p_project_id UUID)
RETURNS TABLE (
  project_id UUID,
  max_resubmissions INTEGER,
  max_acceptable_gps_accuracy_meters NUMERIC,
  gps_borderline_band_meters NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL
     OR NOT public.has_project_role(p_project_id, v_user_id, ARRAY['worker', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    pp.project_id,
    pp.max_resubmissions,
    pp.max_acceptable_gps_accuracy_meters,
    pp.gps_borderline_band_meters
  FROM public.project_policies pp
  WHERE pp.project_id = p_project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_worker_project_policy(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_worker_project_policy(UUID) TO authenticated, service_role;
