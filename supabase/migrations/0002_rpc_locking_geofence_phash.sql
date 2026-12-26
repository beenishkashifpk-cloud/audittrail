-- ============================================================================
-- AuditTrail Migration 0002: Transactional RPCs, Row Locking, PostGIS & pHash
-- ============================================================================

-- 1. Atomic Project Creation (creates project + safe default policies + owner manager membership)
CREATE OR REPLACE FUNCTION public.create_project_with_owner(
  p_name TEXT,
  p_code TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL
)
RETURNS public.projects
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_project public.projects;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO public.projects (name, code, description, created_by)
  VALUES (trim(p_name), NULLIF(trim(COALESCE(p_code, '')), ''), NULLIF(trim(COALESCE(p_description, '')), ''), v_user_id)
  RETURNING * INTO v_project;

  INSERT INTO public.project_policies (project_id, updated_by)
  VALUES (v_project.id, v_user_id);

  INSERT INTO public.project_members (project_id, user_id, role, added_by)
  VALUES (v_project.id, v_user_id, 'manager', v_user_id);

  RETURN v_project;
END;
$$;

REVOKE ALL ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) TO authenticated;

-- 2. Authoritative Server-Side PostGIS Distance (longitude FIRST, latitude SECOND, SRID 4326 -> meters)
CREATE OR REPLACE FUNCTION public.compute_site_distance_meters(
  p_site_id UUID,
  p_longitude DOUBLE PRECISION,
  p_latitude DOUBLE PRECISION
)
RETURNS TABLE (
  site_id UUID,
  project_id UUID,
  radius_meters NUMERIC,
  distance_meters NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    s.id AS site_id,
    s.project_id,
    s.radius_meters,
    ROUND(
      ST_Distance(
        s.location,
        ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography
      )::NUMERIC,
      2
    ) AS distance_meters
  FROM public.sites s
  WHERE s.id = p_site_id;
$$;

REVOKE ALL ON FUNCTION public.compute_site_distance_meters(UUID, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.compute_site_distance_meters(UUID, DOUBLE PRECISION, DOUBLE PRECISION) TO service_role;

-- 3. Native PostgreSQL 64-bit pHash Hamming Distance Lookup using bit_count(a # b)
CREATE OR REPLACE FUNCTION public.find_similar_phash_submissions(
  p_project_id UUID,
  p_phash BIGINT,
  p_max_distance INTEGER,
  p_scope TEXT DEFAULT 'project',
  p_exclude_submission_id UUID DEFAULT NULL
)
RETURNS TABLE (
  submission_id UUID,
  milestone_id UUID,
  project_id UUID,
  hamming_distance INTEGER,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id AS submission_id,
    s.milestone_id,
    s.project_id,
    bit_count((s.phash # p_phash)::bit(64))::INTEGER AS hamming_distance,
    s.created_at
  FROM public.submissions s
  WHERE s.phash IS NOT NULL
    AND (p_exclude_submission_id IS NULL OR s.id <> p_exclude_submission_id)
    AND (p_scope = 'global' OR s.project_id = p_project_id)
    AND bit_count((s.phash # p_phash)::bit(64)) <= p_max_distance
  ORDER BY hamming_distance ASC, s.created_at DESC
  LIMIT 5;
$$;

REVOKE ALL ON FUNCTION public.find_similar_phash_submissions(UUID, BIGINT, INTEGER, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_similar_phash_submissions(UUID, BIGINT, INTEGER, TEXT, UUID) TO service_role;

-- 4. Transactional Row-Locked Manager Review Decision (SELECT ... FOR UPDATE + Idempotency)
-- Guarantees exactly ONE valid state transition under concurrent approve/reject requests.
CREATE OR REPLACE FUNCTION public.review_milestone_atomic(
  p_actor_id UUID,
  p_milestone_id UUID,
  p_submission_id UUID,
  p_decision TEXT,
  p_reason TEXT,
  p_idempotency_key TEXT,
  p_request_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_idem public.idempotency_keys;
  v_milestone public.milestones;
  v_submission public.submissions;
  v_policy public.project_policies;
  v_is_manager BOOLEAN;
  v_old_status TEXT;
  v_new_status TEXT;
  v_result JSONB;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'INVALID_DECISION', 'message', 'Decision must be approved or rejected');
  END IF;

  IF p_decision = 'rejected' AND char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'REJECTION_REASON_REQUIRED', 'message', 'A clear rejection reason is required');
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'IDEMPOTENCY_KEY_REQUIRED', 'message', 'A valid idempotency key is required');
  END IF;

  -- Lock milestone row FIRST to serialize all concurrent decisions on this milestone
  SELECT * INTO v_milestone
  FROM public.milestones
  WHERE id = p_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'code', 'MILESTONE_NOT_FOUND', 'message', 'Milestone not found');
  END IF;

  -- Check idempotency key inside the locked transaction
  SELECT * INTO v_existing_idem
  FROM public.idempotency_keys
  WHERE actor_id = p_actor_id
    AND operation = 'review_milestone:' || p_milestone_id::TEXT
    AND key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_idem.request_hash = p_request_hash THEN
      RETURN jsonb_build_object(
        'ok', true,
        'status', COALESCE(v_existing_idem.response_status, 200),
        'replayed', true,
        'data', v_existing_idem.response_body
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'status', 409,
        'code', 'IDEMPOTENCY_CONFLICT',
        'message', 'Idempotency key already used with a different decision payload'
      );
    END IF;
  END IF;

  -- Verify actor is an authorized manager of this project
  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = v_milestone.project_id
      AND user_id = p_actor_id
      AND role = 'manager'
  ) INTO v_is_manager;

  IF NOT v_is_manager THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'code', 'FORBIDDEN', 'message', 'Only project managers can review milestones');
  END IF;

  -- Re-check state machine transition under the row lock
  v_old_status := v_milestone.status;
  IF v_old_status <> 'submitted' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'INVALID_STATE_TRANSITION',
      'message', format('Cannot %s milestone from current status "%s"', p_decision, v_old_status),
      'current_status', v_old_status
    );
  END IF;

  -- Lock & validate submission belongs to this milestone
  SELECT * INTO v_submission
  FROM public.submissions
  WHERE id = p_submission_id AND milestone_id = p_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'code', 'SUBMISSION_NOT_FOUND', 'message', 'Submission not found for this milestone');
  END IF;

  -- Enforce self-approval policy
  SELECT * INTO v_policy FROM public.project_policies WHERE project_id = v_milestone.project_id;
  IF COALESCE(v_policy.allow_manager_self_approval, FALSE) = FALSE AND v_submission.worker_id = p_actor_id THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'code', 'SELF_APPROVAL_FORBIDDEN', 'message', 'Managers cannot review their own submitted evidence');
  END IF;

  v_new_status := p_decision;

  -- Update submission review status
  UPDATE public.submissions
  SET review_status = v_new_status
  WHERE id = p_submission_id;

  -- Update milestone atomically
  UPDATE public.milestones
  SET
    status = v_new_status,
    approved_submission_id = CASE WHEN v_new_status = 'approved' THEN p_submission_id ELSE NULL END,
    reviewed_by = p_actor_id,
    reviewed_at = NOW(),
    review_notes = NULLIF(trim(COALESCE(p_reason, '')), '')
  WHERE id = p_milestone_id;

  -- Append immutable status history event
  INSERT INTO public.milestone_status_history (
    project_id, milestone_id, submission_id, old_status, new_status,
    actor_id, reason, idempotency_key
  ) VALUES (
    v_milestone.project_id, p_milestone_id, p_submission_id, v_old_status, v_new_status,
    p_actor_id, NULLIF(trim(COALESCE(p_reason, '')), ''), p_idempotency_key
  );

  v_result := jsonb_build_object(
    'milestone_id', p_milestone_id,
    'submission_id', p_submission_id,
    'old_status', v_old_status,
    'new_status', v_new_status,
    'reviewed_by', p_actor_id,
    'reviewed_at', NOW()
  );

  -- Record idempotency outcome atomically inside the same transaction
  INSERT INTO public.idempotency_keys (
    actor_id, operation, key, request_hash, response_status, response_body
  ) VALUES (
    p_actor_id, 'review_milestone:' || p_milestone_id::TEXT, p_idempotency_key, p_request_hash, 200, v_result
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 200,
    'replayed', false,
    'data', v_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_milestone_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_milestone_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- 5. Privacy-Scoped Client Approved Evidence Projection
-- Ensures Clients NEVER see worker-private GPS or internal duplicate warnings unless project policy explicitly enables them.
CREATE OR REPLACE FUNCTION public.get_client_approved_evidence(p_project_id UUID)
RETURNS TABLE (
  submission_id UUID,
  milestone_id UUID,
  milestone_title TEXT,
  storage_path TEXT,
  received_at TIMESTAMPTZ,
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
  v_user_id UUID := auth.uid();
  v_policy public.project_policies;
BEGIN
  IF v_user_id IS NULL OR NOT public.has_project_role(p_project_id, v_user_id, ARRAY['client', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_policy FROM public.project_policies WHERE project_id = p_project_id;

  RETURN QUERY
  SELECT
    s.id AS submission_id,
    m.id AS milestone_id,
    m.title AS milestone_title,
    s.storage_path,
    s.received_at,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.location_status ELSE NULL END AS location_status,
    CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.distance_from_site_meters ELSE NULL END AS distance_from_site_meters,
    CASE WHEN COALESCE(v_policy.client_can_view_duplicate_flags, FALSE) THEN s.duplicate_status ELSE NULL END AS duplicate_status
  FROM public.submissions s
  JOIN public.milestones m ON m.approved_submission_id = s.id
  WHERE m.project_id = p_project_id
    AND m.status = 'approved'
    AND s.review_status = 'approved'
  ORDER BY m.due_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_client_approved_evidence(UUID) TO authenticated;
