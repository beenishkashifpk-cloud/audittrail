-- ============================================================================
-- AuditTrail Migration 0005: Race-Safe In-Transaction SHA-256 & pHash Detection
-- Uses pg_advisory_xact_lock scoped to project/global boundary inside
-- create_submission_atomic so two simultaneous uploads cannot both pass
-- duplicate detection before either commits.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_submission_atomic(
  p_worker_id UUID,
  p_milestone_id UUID,
  p_storage_path TEXT,
  p_mime_type TEXT,
  p_file_size_bytes INTEGER,
  p_image_width INTEGER,
  p_image_height INTEGER,
  p_captured_at TIMESTAMPTZ,
  p_longitude DOUBLE PRECISION,
  p_latitude DOUBLE PRECISION,
  p_gps_accuracy_meters NUMERIC,
  p_distance_from_site_meters NUMERIC,
  p_location_status TEXT,
  p_sha256 TEXT,
  p_phash BIGINT,
  p_duplicate_status TEXT,
  p_duplicate_match_submission_id UUID,
  p_duplicate_hamming_distance INTEGER,
  p_worker_notes TEXT,
  p_idempotency_key TEXT,
  p_request_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_milestone public.milestones;
  v_policy public.project_policies;
  v_existing_idem public.idempotency_keys;
  v_attempt INTEGER;
  v_old_status TEXT;
  v_submission public.submissions;
  v_captured_geog GEOGRAPHY(POINT, 4326);
  v_dup_scope TEXT;
  v_phash_threshold INTEGER;
  v_exact_match_id UUID;
  v_similar_match_id UUID;
  v_similar_distance INTEGER;
  v_final_dup_status TEXT := 'none';
  v_final_dup_match_id UUID := NULL;
  v_final_dup_hamming INTEGER := NULL;
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'IDEMPOTENCY_KEY_REQUIRED',
      'message', 'A valid idempotency key is required'
    );
  END IF;

  -- Lock milestone row FIRST to serialize attempts and manager review on this milestone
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

  -- Check idempotency key inside the row lock (retries never self-flag as duplicates)
  SELECT * INTO v_existing_idem
  FROM public.idempotency_keys
  WHERE actor_id = p_worker_id
    AND operation = 'submit_evidence:' || p_milestone_id::TEXT
    AND key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_idem.request_hash = p_request_hash THEN
      RETURN jsonb_build_object(
        'ok', true,
        'status', COALESCE(v_existing_idem.response_status, 201),
        'replayed', true,
        'data', v_existing_idem.response_body
      );
    ELSE
      RETURN jsonb_build_object(
        'ok', false,
        'status', 409,
        'code', 'IDEMPOTENCY_CONFLICT',
        'message', 'Idempotency key already used with a different submission payload'
      );
    END IF;
  END IF;

  -- Verify active worker assignment
  IF NOT public.is_assigned_worker(p_milestone_id, p_worker_id) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'NOT_ASSIGNED',
      'message', 'You are not actively assigned to this milestone'
    );
  END IF;

  -- Validate milestone state transition (pending | rejected -> submitted)
  v_old_status := v_milestone.status;
  IF v_old_status NOT IN ('pending', 'rejected') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'INVALID_MILESTONE_STATE',
      'message', format('Milestone cannot accept evidence while in "%s" status', v_old_status),
      'current_status', v_old_status
    );
  END IF;

  -- Load project policies
  SELECT * INTO v_policy FROM public.project_policies WHERE project_id = v_milestone.project_id;

  IF v_old_status = 'rejected'
     AND v_policy.max_resubmissions IS NOT NULL
     AND GREATEST(0, v_milestone.submission_count - 1) >= v_policy.max_resubmissions THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'MAX_RESUBMISSIONS_REACHED',
      'message', format('Maximum resubmission limit (%s) reached for this project', v_policy.max_resubmissions)
    );
  END IF;

  -- RACE-SAFE DUPLICATE CHECK:
  -- Acquire transaction-scoped advisory lock on the duplicate-check boundary so two
  -- concurrent uploads cannot both query before either commits.
  v_dup_scope := COALESCE(v_policy.duplicate_check_scope, 'project');
  v_phash_threshold := v_policy.phash_hamming_threshold;

  PERFORM pg_advisory_xact_lock(
    hashtext(
      'audittrail_dup_scope:' ||
      CASE WHEN v_dup_scope = 'global' THEN 'global' ELSE v_milestone.project_id::TEXT END
    )
  );

  -- 1) Exact byte-for-byte SHA-256 duplicate lookup
  SELECT s.id INTO v_exact_match_id
  FROM public.submissions s
  WHERE s.sha256 = p_sha256
    AND (v_dup_scope = 'global' OR s.project_id = v_milestone.project_id)
  ORDER BY s.created_at ASC
  LIMIT 1;

  IF v_exact_match_id IS NOT NULL THEN
    v_final_dup_status := 'exact_match';
    v_final_dup_match_id := v_exact_match_id;
    v_final_dup_hamming := 0;
  ELSIF p_phash IS NOT NULL AND v_phash_threshold IS NOT NULL THEN
    -- 2) Perceptual 64-bit DCT pHash Hamming distance lookup (only when threshold confirmed in policy)
    SELECT
      s.id,
      bit_count((s.phash # p_phash)::bit(64))::INTEGER
    INTO v_similar_match_id, v_similar_distance
    FROM public.submissions s
    WHERE s.phash IS NOT NULL
      AND (v_dup_scope = 'global' OR s.project_id = v_milestone.project_id)
      AND bit_count((s.phash # p_phash)::bit(64)) <= v_phash_threshold
    ORDER BY bit_count((s.phash # p_phash)::bit(64)) ASC, s.created_at ASC
    LIMIT 1;

    IF v_similar_match_id IS NOT NULL THEN
      v_final_dup_status := 'similar_match';
      v_final_dup_match_id := v_similar_match_id;
      v_final_dup_hamming := v_similar_distance;
    END IF;
  END IF;

  -- Mark any prior pending_review rows superseded
  UPDATE public.submissions
  SET review_status = 'superseded'
  WHERE milestone_id = p_milestone_id
    AND review_status = 'pending_review';

  v_attempt := v_milestone.submission_count + 1;

  IF p_longitude IS NOT NULL AND p_latitude IS NOT NULL THEN
    v_captured_geog := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
  ELSE
    v_captured_geog := NULL;
  END IF;

  INSERT INTO public.submissions (
    project_id,
    milestone_id,
    worker_id,
    attempt_number,
    storage_path,
    mime_type,
    file_size_bytes,
    image_width,
    image_height,
    captured_at,
    received_at,
    captured_location,
    gps_accuracy_meters,
    distance_from_site_meters,
    location_status,
    sha256,
    phash,
    phash_version,
    duplicate_status,
    duplicate_match_submission_id,
    duplicate_hamming_distance,
    review_status,
    worker_notes
  )
  VALUES (
    v_milestone.project_id,
    p_milestone_id,
    p_worker_id,
    v_attempt,
    p_storage_path,
    p_mime_type,
    p_file_size_bytes,
    p_image_width,
    p_image_height,
    p_captured_at,
    NOW(),
    v_captured_geog,
    p_gps_accuracy_meters,
    p_distance_from_site_meters,
    p_location_status,
    p_sha256,
    p_phash,
    'dct64-v1',
    v_final_dup_status,
    v_final_dup_match_id,
    v_final_dup_hamming,
    'pending_review',
    NULLIF(trim(COALESCE(p_worker_notes, '')), '')
  )
  RETURNING * INTO v_submission;

  -- Move milestone to 'submitted' (Pending Manager Review — NEVER auto-approved!)
  UPDATE public.milestones
  SET
    status = 'submitted',
    submission_count = v_attempt
  WHERE id = p_milestone_id;

  -- Append immutable status history event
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
  )
  VALUES (
    v_milestone.project_id,
    p_milestone_id,
    v_submission.id,
    v_old_status,
    'submitted',
    p_worker_id,
    NULLIF(trim(COALESCE(p_worker_notes, '')), ''),
    p_idempotency_key,
    jsonb_build_object(
      'attempt_number', v_attempt,
      'location_status', p_location_status,
      'distance_from_site_meters', p_distance_from_site_meters,
      'duplicate_status', v_final_dup_status,
      'duplicate_hamming_distance', v_final_dup_hamming,
      'duplicate_scope', v_dup_scope,
      'phash_threshold_configured', (v_phash_threshold IS NOT NULL)
    )
  );

  v_result := jsonb_build_object(
    'submission_id', v_submission.id,
    'project_id', v_submission.project_id,
    'milestone_id', v_submission.milestone_id,
    'attempt_number', v_submission.attempt_number,
    'received_at', v_submission.received_at,
    'distance_from_site_meters', v_submission.distance_from_site_meters,
    'gps_accuracy_meters', v_submission.gps_accuracy_meters,
    'location_status', v_submission.location_status,
    'duplicate_status', v_submission.duplicate_status,
    'duplicate_match_submission_id', v_submission.duplicate_match_submission_id,
    'duplicate_hamming_distance', v_submission.duplicate_hamming_distance,
    'phash_version', v_submission.phash_version,
    'phash_threshold_configured', (v_phash_threshold IS NOT NULL),
    'sha256', v_submission.sha256,
    'review_status', v_submission.review_status,
    'milestone_status', 'submitted'
  );

  INSERT INTO public.idempotency_keys (
    actor_id, operation, key, request_hash, response_status, response_body
  )
  VALUES (
    p_worker_id,
    'submit_evidence:' || p_milestone_id::TEXT,
    p_idempotency_key,
    p_request_hash,
    201,
    v_result
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 201,
    'replayed', false,
    'data', v_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_submission_atomic(
  UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TIMESTAMPTZ,
  DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, NUMERIC, TEXT,
  TEXT, BIGINT, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_submission_atomic(
  UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TIMESTAMPTZ,
  DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, NUMERIC, TEXT,
  TEXT, BIGINT, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT
) TO service_role;
