-- ============================================================================
-- AuditTrail Migration 0007: Open-Meteo Weather Targets, Immutable Penalty
-- Override History, Atomic Penalty Upsert/Override RPCs, and Notification Inbox
-- ============================================================================

-- 1. Service-role PostGIS site target helper for Open-Meteo fetches (ST_Y = lat, ST_X = lon)
CREATE OR REPLACE FUNCTION public.get_site_weather_target(p_site_id UUID)
RETURNS TABLE (
  site_id UUID,
  project_id UUID,
  site_name TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  timezone TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT
    s.id AS site_id,
    s.project_id,
    s.name AS site_name,
    ST_Y(s.location::geometry) AS latitude,
    ST_X(s.location::geometry) AS longitude,
    s.timezone
  FROM public.sites s
  WHERE s.id = p_site_id;
$$;

REVOKE ALL ON FUNCTION public.get_site_weather_target(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_site_weather_target(UUID) TO service_role;

-- 2. Extend penalty_assessments with explicit override timestamp & evaluator actor
ALTER TABLE public.penalty_assessments
  ADD COLUMN IF NOT EXISTS overridden_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_evaluated_by UUID REFERENCES public.profiles(id) ON DELETE RESTRICT;

-- 3. Immutable Append-Only Penalty Assessment & Override Audit History
CREATE TABLE IF NOT EXISTS public.penalty_assessment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.penalty_assessments(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  milestone_id UUID NOT NULL REFERENCES public.milestones(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('evaluated', 'recalculated', 'overridden', 'disabled_unconfirmed')),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  previous_amount NUMERIC(12, 2),
  new_amount NUMERIC(12, 2),
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_penalty_history_milestone
  ON public.penalty_assessment_history(milestone_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_penalty_history_project
  ON public.penalty_assessment_history(project_id, created_at DESC);

ALTER TABLE public.penalty_assessment_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "penalty_history_select_scoped"
  ON public.penalty_assessment_history FOR SELECT TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    OR (
      public.has_project_role(project_id, auth.uid(), ARRAY['client'])
      AND EXISTS (
        SELECT 1 FROM public.project_policies pp
        WHERE pp.project_id = penalty_assessment_history.project_id
          AND pp.client_can_view_penalties = TRUE
      )
    )
  );

CREATE OR REPLACE FUNCTION public.prevent_penalty_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Penalty assessment audit history is append-only and cannot be updated or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_penalty_history_mutation ON public.penalty_assessment_history;
CREATE TRIGGER trg_prevent_penalty_history_mutation
  BEFORE UPDATE OR DELETE ON public.penalty_assessment_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_penalty_history_mutation();

-- 4. Atomic Server-Side Penalty Upsert RPC (Row-Locked & Duplicate-Safe via UNIQUE(milestone_id))
CREATE OR REPLACE FUNCTION public.upsert_penalty_assessment_atomic(
  p_actor_id UUID,
  p_milestone_id UUID,
  p_enforcement_enabled BOOLEAN,
  p_status TEXT,
  p_total_late_days INTEGER,
  p_rain_exempt_days INTEGER,
  p_manual_review_days INTEGER,
  p_chargeable_days INTEGER,
  p_rate_per_day_snapshot NUMERIC,
  p_currency_snapshot TEXT,
  p_computed_amount NUMERIC,
  p_breakdown JSONB,
  p_preserve_override BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_milestone public.milestones;
  v_existing public.penalty_assessments;
  v_assessment public.penalty_assessments;
  v_is_manager BOOLEAN;
  v_prev_status TEXT;
  v_prev_amount NUMERIC(12, 2);
  v_event_type TEXT;
BEGIN
  IF p_status NOT IN ('disabled_unconfirmed', 'computed', 'manual_review_required', 'overridden') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'INVALID_PENALTY_STATUS', 'message', 'Invalid penalty assessment status');
  END IF;

  -- Lock milestone row FIRST to keep lock order consistent across all milestone workflows
  SELECT * INTO v_milestone
  FROM public.milestones
  WHERE id = p_milestone_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'code', 'MILESTONE_NOT_FOUND', 'message', 'Milestone not found');
  END IF;

  -- Verify actor is an authorized manager of the milestone's project
  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = v_milestone.project_id
      AND user_id = p_actor_id
      AND role = 'manager'
  ) INTO v_is_manager;

  IF NOT v_is_manager THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'code', 'FORBIDDEN', 'message', 'Only authorized project managers can evaluate milestone penalties');
  END IF;

  SELECT * INTO v_existing
  FROM public.penalty_assessments
  WHERE milestone_id = p_milestone_id
  FOR UPDATE;

  v_prev_status := v_existing.status;
  v_prev_amount := COALESCE(v_existing.override_amount, v_existing.computed_amount);

  -- Respect existing manual Manager overrides unless explicitly overwritten
  IF v_existing.id IS NOT NULL
     AND v_existing.status = 'overridden'
     AND p_preserve_override = TRUE THEN
    UPDATE public.penalty_assessments
    SET
      total_late_days = GREATEST(0, p_total_late_days),
      rain_exempt_days = GREATEST(0, p_rain_exempt_days),
      manual_review_days = GREATEST(0, p_manual_review_days),
      chargeable_days = GREATEST(0, p_chargeable_days),
      rate_per_day_snapshot = p_rate_per_day_snapshot,
      currency_snapshot = p_currency_snapshot,
      computed_amount = p_computed_amount,
      breakdown = COALESCE(p_breakdown, '[]'::jsonb),
      last_evaluated_by = p_actor_id,
      calculated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_assessment;

    v_event_type := 'recalculated';
  ELSE
    INSERT INTO public.penalty_assessments (
      project_id,
      milestone_id,
      enforcement_enabled,
      status,
      total_late_days,
      rain_exempt_days,
      manual_review_days,
      chargeable_days,
      rate_per_day_snapshot,
      currency_snapshot,
      computed_amount,
      override_amount,
      override_reason,
      overridden_by,
      overridden_at,
      last_evaluated_by,
      breakdown,
      calculated_at
    ) VALUES (
      v_milestone.project_id,
      p_milestone_id,
      p_enforcement_enabled,
      p_status,
      GREATEST(0, p_total_late_days),
      GREATEST(0, p_rain_exempt_days),
      GREATEST(0, p_manual_review_days),
      GREATEST(0, p_chargeable_days),
      p_rate_per_day_snapshot,
      p_currency_snapshot,
      p_computed_amount,
      NULL,
      NULL,
      NULL,
      NULL,
      p_actor_id,
      COALESCE(p_breakdown, '[]'::jsonb),
      NOW()
    )
    ON CONFLICT (milestone_id) DO UPDATE
    SET
      enforcement_enabled = EXCLUDED.enforcement_enabled,
      status = EXCLUDED.status,
      total_late_days = EXCLUDED.total_late_days,
      rain_exempt_days = EXCLUDED.rain_exempt_days,
      manual_review_days = EXCLUDED.manual_review_days,
      chargeable_days = EXCLUDED.chargeable_days,
      rate_per_day_snapshot = EXCLUDED.rate_per_day_snapshot,
      currency_snapshot = EXCLUDED.currency_snapshot,
      computed_amount = EXCLUDED.computed_amount,
      override_amount = NULL,
      override_reason = NULL,
      overridden_by = NULL,
      overridden_at = NULL,
      last_evaluated_by = EXCLUDED.last_evaluated_by,
      breakdown = EXCLUDED.breakdown,
      calculated_at = NOW()
    RETURNING * INTO v_assessment;

    v_event_type := CASE
      WHEN NOT p_enforcement_enabled THEN 'disabled_unconfirmed'
      WHEN v_existing.id IS NOT NULL THEN 'recalculated'
      ELSE 'evaluated'
    END;
  END IF;

  INSERT INTO public.penalty_assessment_history (
    assessment_id,
    project_id,
    milestone_id,
    event_type,
    previous_status,
    new_status,
    previous_amount,
    new_amount,
    actor_id,
    reason,
    snapshot
  ) VALUES (
    v_assessment.id,
    v_milestone.project_id,
    p_milestone_id,
    v_event_type,
    v_prev_status,
    v_assessment.status,
    v_prev_amount,
    COALESCE(v_assessment.override_amount, v_assessment.computed_amount),
    p_actor_id,
    CASE WHEN v_existing.status = 'overridden' AND p_preserve_override THEN 'Weather & late days refreshed while preserving existing manager override.' ELSE NULL END,
    jsonb_build_object(
      'total_late_days', v_assessment.total_late_days,
      'rain_exempt_days', v_assessment.rain_exempt_days,
      'manual_review_days', v_assessment.manual_review_days,
      'chargeable_days', v_assessment.chargeable_days,
      'computed_amount', v_assessment.computed_amount,
      'override_amount', v_assessment.override_amount
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 200,
    'data', row_to_json(v_assessment)::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_penalty_assessment_atomic(
  UUID, UUID, BOOLEAN, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC, TEXT, NUMERIC, JSONB, BOOLEAN
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_penalty_assessment_atomic(
  UUID, UUID, BOOLEAN, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC, TEXT, NUMERIC, JSONB, BOOLEAN
) TO service_role;

-- 5. Atomic Manager Penalty Override RPC (Row-Locked + Idempotent + Immutable History)
CREATE OR REPLACE FUNCTION public.override_penalty_atomic(
  p_actor_id UUID,
  p_assessment_id UUID,
  p_override_amount NUMERIC,
  p_override_reason TEXT,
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
  v_assessment public.penalty_assessments;
  v_milestone public.milestones;
  v_updated public.penalty_assessments;
  v_is_manager BOOLEAN;
  v_clean_reason TEXT;
  v_prev_status TEXT;
  v_prev_amount NUMERIC(12, 2);
  v_result JSONB;
BEGIN
  IF p_override_amount IS NULL OR p_override_amount < 0 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'INVALID_OVERRIDE_AMOUNT', 'message', 'Override amount must be zero or positive');
  END IF;

  v_clean_reason := NULLIF(trim(COALESCE(p_override_reason, '')), '');
  IF char_length(COALESCE(v_clean_reason, '')) < 5 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'OVERRIDE_REASON_REQUIRED', 'message', 'A clear manager override reason (at least 5 characters) is required');
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'code', 'IDEMPOTENCY_KEY_REQUIRED', 'message', 'A valid idempotency key is required');
  END IF;

  SELECT * INTO v_assessment
  FROM public.penalty_assessments
  WHERE id = p_assessment_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'code', 'ASSESSMENT_NOT_FOUND', 'message', 'Penalty assessment not found');
  END IF;

  -- Lock milestone row FIRST to preserve global lock order across all workflows
  SELECT * INTO v_milestone
  FROM public.milestones
  WHERE id = v_assessment.milestone_id
  FOR UPDATE;

  SELECT * INTO v_assessment
  FROM public.penalty_assessments
  WHERE id = p_assessment_id
  FOR UPDATE;

  SELECT * INTO v_existing_idem
  FROM public.idempotency_keys
  WHERE actor_id = p_actor_id
    AND operation = 'override_penalty:' || p_assessment_id::TEXT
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
        'message', 'Idempotency key already used with a different override payload'
      );
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.project_members
    WHERE project_id = v_assessment.project_id
      AND user_id = p_actor_id
      AND role = 'manager'
  ) INTO v_is_manager;

  IF NOT v_is_manager THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'code', 'FORBIDDEN', 'message', 'Only authorized project managers can override penalty assessments');
  END IF;

  v_prev_status := v_assessment.status;
  v_prev_amount := COALESCE(v_assessment.override_amount, v_assessment.computed_amount);

  UPDATE public.penalty_assessments
  SET
    status = 'overridden',
    override_amount = ROUND(p_override_amount, 2),
    override_reason = v_clean_reason,
    overridden_by = p_actor_id,
    overridden_at = NOW()
  WHERE id = p_assessment_id
  RETURNING * INTO v_updated;

  INSERT INTO public.penalty_assessment_history (
    assessment_id,
    project_id,
    milestone_id,
    event_type,
    previous_status,
    new_status,
    previous_amount,
    new_amount,
    actor_id,
    reason,
    snapshot
  ) VALUES (
    v_updated.id,
    v_updated.project_id,
    v_updated.milestone_id,
    'overridden',
    v_prev_status,
    'overridden',
    v_prev_amount,
    v_updated.override_amount,
    p_actor_id,
    v_clean_reason,
    jsonb_build_object(
      'computed_amount', v_updated.computed_amount,
      'override_amount', v_updated.override_amount,
      'currency_snapshot', v_updated.currency_snapshot
    )
  );

  v_result := row_to_json(v_updated)::jsonb;

  INSERT INTO public.idempotency_keys (
    actor_id, operation, key, request_hash, response_status, response_body
  ) VALUES (
    p_actor_id,
    'override_penalty:' || p_assessment_id::TEXT,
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

REVOKE ALL ON FUNCTION public.override_penalty_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.override_penalty_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT) TO service_role;

-- 6. Extend notifications for deduplication, read receipts & scoped recipient reads
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key
  ON public.notifications(dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications(recipient_user_id, created_at DESC)
  WHERE recipient_user_id IS NOT NULL;

-- Recipients (Workers / Clients / Managers) can view ONLY notifications addressed directly to them
CREATE POLICY "notifications_select_own_recipient"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()
    AND public.is_project_member(project_id, auth.uid())
  );

-- Recipients may update read_at ONLY on their own rows; trigger blocks changing any other column
CREATE POLICY "notifications_update_own_read_at"
  ON public.notifications FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_notification_recipient_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'authenticated' THEN
    IF NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.milestone_id IS DISTINCT FROM OLD.milestone_id
       OR NEW.event_type IS DISTINCT FROM OLD.event_type
       OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.recipient_email IS DISTINCT FROM OLD.recipient_email
       OR NEW.subject IS DISTINCT FROM OLD.subject
       OR NEW.payload IS DISTINCT FROM OLD.payload
       OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status
       OR NEW.attempt_count IS DISTINCT FROM OLD.attempt_count
       OR NEW.provider_message_id IS DISTINCT FROM OLD.provider_message_id
       OR NEW.last_error IS DISTINCT FROM OLD.last_error
       OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key THEN
      RAISE EXCEPTION 'Authenticated users may only mark notifications as read';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_notification_recipient_update ON public.notifications;
CREATE TRIGGER trg_guard_notification_recipient_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_recipient_update();
