-- ============================================================================
-- AuditTrail Migration 0006: Manager Review Row-Locking Hardening,
-- Audit History Immutability & PostGIS Submission Coordinate Helper
-- ============================================================================

-- 1. Harden review_milestone_atomic (preserves exact 7-arg signature from 0002)
-- Adds:
--   * Stale / superseded submission guard (v_submission.review_status <> 'pending_review' -> 409)
--   * Structured audit history metadata & reason snapshot in idempotency response
--   * Strict lock order: milestones FOR UPDATE -> idempotency_keys FOR UPDATE -> submissions FOR UPDATE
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
  v_clean_reason TEXT;
  v_reviewed_at TIMESTAMPTZ;
  v_result JSONB;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_DECISION',
      'message', 'Decision must be approved or rejected'
    );
  END IF;

  v_clean_reason := NULLIF(trim(COALESCE(p_reason, '')), '');

  IF p_decision = 'rejected' AND char_length(COALESCE(v_clean_reason, '')) < 3 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'REJECTION_REASON_REQUIRED',
      'message', 'A clear rejection reason (at least 3 characters) is required'
    );
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'IDEMPOTENCY_KEY_REQUIRED',
      'message', 'A valid idempotency key is required'
    );
  END IF;

  -- Lock milestone row FIRST to serialize all concurrent manager decisions and worker submissions
  SELECT * INTO v_milestone
  FROM public.milestones
  WHERE id = p_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 404,
      'code', 'MILESTONE_NOT_FOUND',
      'message', 'Milestone not found'
    );
  END IF;

  -- Check idempotency key inside the row lock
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
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'FORBIDDEN',
      'message', 'Only project managers can review milestones'
    );
  END IF;

  -- Lock & validate submission belongs to this milestone
  SELECT * INTO v_submission
  FROM public.submissions
  WHERE id = p_submission_id AND milestone_id = p_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 404,
      'code', 'SUBMISSION_NOT_FOUND',
      'message', 'Submission not found for this milestone'
    );
  END IF;

  -- Re-check milestone state machine under the row lock (blocks simultaneous competing decisions)
  v_old_status := v_milestone.status;
  IF v_old_status <> 'submitted' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'INVALID_STATE_TRANSITION',
      'message', format(
        'Cannot %s milestone from current status "%s". Another decision may already have been recorded.',
        p_decision,
        v_old_status
      ),
      'current_status', v_old_status
    );
  END IF;

  -- Ensure only the active pending_review attempt can be decided (never a superseded/historical attempt)
  IF v_submission.review_status <> 'pending_review' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'SUBMISSION_NOT_PENDING',
      'message', format(
        'Submission attempt #%s is already "%s" and can no longer be reviewed.',
        v_submission.attempt_number,
        v_submission.review_status
      ),
      'current_review_status', v_submission.review_status
    );
  END IF;

  -- Enforce project self-approval policy (default FALSE: managers cannot review their own evidence)
  SELECT * INTO v_policy FROM public.project_policies WHERE project_id = v_milestone.project_id;
  IF COALESCE(v_policy.allow_manager_self_approval, FALSE) = FALSE AND v_submission.worker_id = p_actor_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'SELF_APPROVAL_FORBIDDEN',
      'message', 'Project policy blocks managers from approving or rejecting their own submitted evidence'
    );
  END IF;

  v_new_status := p_decision;
  v_reviewed_at := NOW();

  -- Update submission review status atomically
  UPDATE public.submissions
  SET review_status = v_new_status
  WHERE id = p_submission_id;

  -- Update milestone atomically (preserving review_notes for both approvals and rejections)
  UPDATE public.milestones
  SET
    status = v_new_status,
    approved_submission_id = CASE WHEN v_new_status = 'approved' THEN p_submission_id ELSE NULL END,
    reviewed_by = p_actor_id,
    reviewed_at = v_reviewed_at,
    review_notes = v_clean_reason
  WHERE id = p_milestone_id;

  -- Append immutable audit history event
  INSERT INTO public.milestone_status_history (
    project_id,
    milestone_id,
    submission_id,
    old_status,
    new_status,
    actor_id,
    reason,
    idempotency_key,
    metadata
  ) VALUES (
    v_milestone.project_id,
    p_milestone_id,
    p_submission_id,
    v_old_status,
    v_new_status,
    p_actor_id,
    v_clean_reason,
    p_idempotency_key,
    jsonb_build_object(
      'decision', v_new_status,
      'attempt_number', v_submission.attempt_number,
      'location_status', v_submission.location_status,
      'duplicate_status', v_submission.duplicate_status
    )
  );

  v_result := jsonb_build_object(
    'milestone_id', p_milestone_id,
    'submission_id', p_submission_id,
    'attempt_number', v_submission.attempt_number,
    'old_status', v_old_status,
    'new_status', v_new_status,
    'review_status', v_new_status,
    'reason', v_clean_reason,
    'reviewed_by', p_actor_id,
    'reviewed_at', v_reviewed_at
  );

  -- Record idempotency outcome atomically inside the same transaction
  INSERT INTO public.idempotency_keys (
    actor_id, operation, key, request_hash, response_status, response_body
  ) VALUES (
    p_actor_id,
    'review_milestone:' || p_milestone_id::TEXT,
    p_idempotency_key,
    p_request_hash,
    200,
    v_result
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

-- 2. Defense-in-depth trigger: keep milestone_status_history strictly append-only
CREATE OR REPLACE FUNCTION public.prevent_milestone_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Milestone audit history is append-only and cannot be updated or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_milestone_history_mutation ON public.milestone_status_history;
CREATE TRIGGER trg_prevent_milestone_history_mutation
  BEFORE UPDATE OR DELETE ON public.milestone_status_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_milestone_history_mutation();

-- 3. PostGIS Coordinate Extraction Helper for Manager Evidence Inspector (service_role only)
-- Returns numeric lat/lon via ST_Y (latitude) and ST_X (longitude) without raw EWKB hex parsing.
CREATE OR REPLACE FUNCTION public.get_submission_coordinates(p_submission_id UUID)
RETURNS TABLE (
  submission_id UUID,
  captured_latitude DOUBLE PRECISION,
  captured_longitude DOUBLE PRECISION,
  site_latitude DOUBLE PRECISION,
  site_longitude DOUBLE PRECISION,
  site_radius_meters NUMERIC,
  site_timezone TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    s.id AS submission_id,
    CASE WHEN s.captured_location IS NOT NULL THEN ST_Y(s.captured_location::geometry) ELSE NULL END AS captured_latitude,
    CASE WHEN s.captured_location IS NOT NULL THEN ST_X(s.captured_location::geometry) ELSE NULL END AS captured_longitude,
    ST_Y(st.location::geometry) AS site_latitude,
    ST_X(st.location::geometry) AS site_longitude,
    st.radius_meters AS site_radius_meters,
    st.timezone AS site_timezone
  FROM public.submissions s
  JOIN public.milestones m ON m.id = s.milestone_id
  JOIN public.sites st ON st.id = m.site_id
  WHERE s.id = p_submission_id;
$$;

REVOKE ALL ON FUNCTION public.get_submission_coordinates(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_submission_coordinates(UUID) TO service_role;
