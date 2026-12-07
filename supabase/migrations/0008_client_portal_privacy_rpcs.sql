-- ============================================================================
-- AuditTrail Migration 0008: Strict Privacy-Scoped Client Portal RPC Helpers
-- Guarantees Clients inspect ONLY Manager-Approved evidence linked to Approved
-- milestones, while masking internal GPS & duplicate signals per policy.
-- ============================================================================

-- 1. List manager-approved evidence records for an authorized Client (or Manager)
-- Invoked strictly by `server-only` code using service_role after JWT auth check,
-- so private `storage_path` is signed server-side and NEVER returned to browser JS.
CREATE OR REPLACE FUNCTION public.get_client_approved_evidence_records(
  p_project_id UUID,
  p_actor_id UUID
)
RETURNS TABLE (
  submission_id UUID,
  project_id UUID,
  milestone_id UUID,
  milestone_title TEXT,
  milestone_due_at TIMESTAMPTZ,
  site_id UUID,
  site_name TEXT,
  site_timezone TEXT,
  storage_path TEXT,
  mime_type TEXT,
  image_width INTEGER,
  image_height INTEGER,
  received_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  location_status TEXT,
  distance_from_site_meters NUMERIC,
  duplicate_status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_policy public.project_policies;
BEGIN
  IF p_actor_id IS NULL
     OR NOT public.has_project_role(p_project_id, p_actor_id, ARRAY['client', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_policy
  FROM public.project_policies
  WHERE project_policies.project_id = p_project_id;

  RETURN QUERY
  SELECT
    s.id AS submission_id,
    m.project_id,
    m.id AS milestone_id,
    m.title AS milestone_title,
    m.due_at AS milestone_due_at,
    st.id AS site_id,
    st.name AS site_name,
    st.timezone AS site_timezone,
    s.storage_path,
    s.mime_type,
    s.image_width,
    s.image_height,
    s.received_at,
    m.reviewed_at AS approved_at,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.location_status ELSE NULL END AS location_status,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.distance_from_site_meters ELSE NULL END AS distance_from_site_meters,
    CASE WHEN COALESCE(v_policy.client_can_view_duplicate_flags, FALSE) THEN s.duplicate_status ELSE NULL END AS duplicate_status
  FROM public.submissions s
  JOIN public.milestones m ON m.approved_submission_id = s.id
  JOIN public.sites st ON st.id = m.site_id
  WHERE m.project_id = p_project_id
    AND m.status = 'approved'
    AND s.review_status = 'approved'
  ORDER BY COALESCE(m.reviewed_at, s.received_at) DESC, m.due_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_approved_evidence_records(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_client_approved_evidence_records(UUID, UUID) TO service_role;

-- 2. Single-submission approved evidence lookup for `/client/evidence/[submissionId]`
-- Returns empty set when caller lacks client/manager membership OR when evidence is NOT approved.
CREATE OR REPLACE FUNCTION public.get_client_single_approved_evidence(
  p_submission_id UUID,
  p_actor_id UUID
)
RETURNS TABLE (
  submission_id UUID,
  project_id UUID,
  project_name TEXT,
  project_code TEXT,
  project_status TEXT,
  milestone_id UUID,
  milestone_title TEXT,
  milestone_description TEXT,
  milestone_due_at TIMESTAMPTZ,
  site_id UUID,
  site_name TEXT,
  site_address TEXT,
  site_timezone TEXT,
  storage_path TEXT,
  mime_type TEXT,
  image_width INTEGER,
  image_height INTEGER,
  received_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  location_status TEXT,
  distance_from_site_meters NUMERIC,
  duplicate_status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project_id UUID;
  v_policy public.project_policies;
BEGIN
  IF p_actor_id IS NULL THEN
    RETURN;
  END IF;

  SELECT s.project_id INTO v_project_id
  FROM public.submissions s
  JOIN public.milestones m ON m.approved_submission_id = s.id
  WHERE s.id = p_submission_id
    AND m.status = 'approved'
    AND s.review_status = 'approved';

  IF v_project_id IS NULL THEN
    -- Either submission doesn't exist or is NOT manager-approved (pending/rejected/superseded)
    RETURN;
  END IF;

  IF NOT public.has_project_role(v_project_id, p_actor_id, ARRAY['client', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_policy
  FROM public.project_policies
  WHERE project_policies.project_id = v_project_id;

  RETURN QUERY
  SELECT
    s.id AS submission_id,
    p.id AS project_id,
    p.name AS project_name,
    p.code AS project_code,
    p.status AS project_status,
    m.id AS milestone_id,
    m.title AS milestone_title,
    m.description AS milestone_description,
    m.due_at AS milestone_due_at,
    st.id AS site_id,
    st.name AS site_name,
    st.address AS site_address,
    st.timezone AS site_timezone,
    s.storage_path,
    s.mime_type,
    s.image_width,
    s.image_height,
    s.received_at,
    m.reviewed_at AS approved_at,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.location_status ELSE NULL END AS location_status,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.distance_from_site_meters ELSE NULL END AS distance_from_site_meters,
    CASE WHEN COALESCE(v_policy.client_can_view_duplicate_flags, FALSE) THEN s.duplicate_status ELSE NULL END AS duplicate_status
  FROM public.submissions s
  JOIN public.milestones m ON m.approved_submission_id = s.id
  JOIN public.projects p ON p.id = m.project_id
  JOIN public.sites st ON st.id = m.site_id
  WHERE s.id = p_submission_id
    AND m.status = 'approved'
    AND s.review_status = 'approved';
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_single_approved_evidence(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_client_single_approved_evidence(UUID, UUID) TO service_role;
