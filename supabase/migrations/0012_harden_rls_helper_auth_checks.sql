-- ============================================================================
-- AuditTrail Migration 0012: Harden SECURITY DEFINER RLS Helpers & Trigger ACLs
--
-- Remediates two defense-in-depth findings across 0001-0011:
--   1. Prevents arbitrary user-ID probing through the 4 SECURITY DEFINER RLS
--      helper functions (`is_project_member`, `has_project_role`,
--      `is_assigned_worker`, `can_view_profile`) when invoked directly via
--      PostgREST by an `authenticated` user. Callers may query only their own
--      `auth.uid()`, unless invoked from the server-only `service_role` role.
--   2. Explicitly revokes default `PUBLIC`, `anon`, and `authenticated` EXECUTE
--      privileges on all 10 `RETURNS TRIGGER` functions (`0001`, `0006`, `0007`)
--      so clean PostgreSQL 16/17 databases match hardened least-privilege ACLs.
--      (PostgreSQL checks trigger function ownership, not caller EXECUTE, when
--      triggers fire on table DML.)
--
-- Purely additive / idempotent (zero table drops, truncations, or data edits).
-- PostgreSQL 16 & 17 compatible.
-- ============================================================================

-- 1. Guard all 4 SECURITY DEFINER RLS helpers against arbitrary user-ID probing.
--    Uses pg_input_is_valid(..., 'jsonb') (PG 16+) so even malformed request.jwt.claims
--    fails closed to FALSE instead of throwing 22P02.
CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_user_id IS NOT NULL
    AND COALESCE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.role', true), ''),
        CASE
          WHEN pg_input_is_valid(COALESCE(current_setting('request.jwt.claims', true), ''), 'jsonb')
          THEN current_setting('request.jwt.claims', true)::jsonb ->> 'role'
          ELSE NULL
        END
      ) = 'service_role'
      OR auth.uid() = p_user_id,
      FALSE
    )
    AND EXISTS (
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
  SELECT
    p_user_id IS NOT NULL
    AND COALESCE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.role', true), ''),
        CASE
          WHEN pg_input_is_valid(COALESCE(current_setting('request.jwt.claims', true), ''), 'jsonb')
          THEN current_setting('request.jwt.claims', true)::jsonb ->> 'role'
          ELSE NULL
        END
      ) = 'service_role'
      OR auth.uid() = p_user_id,
      FALSE
    )
    AND EXISTS (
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
  SELECT
    p_user_id IS NOT NULL
    AND COALESCE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.role', true), ''),
        CASE
          WHEN pg_input_is_valid(COALESCE(current_setting('request.jwt.claims', true), ''), 'jsonb')
          THEN current_setting('request.jwt.claims', true)::jsonb ->> 'role'
          ELSE NULL
        END
      ) = 'service_role'
      OR auth.uid() = p_user_id,
      FALSE
    )
    AND EXISTS (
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
  SELECT
    p_target_user_id IS NOT NULL
    AND p_viewer_id IS NOT NULL
    AND COALESCE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.role', true), ''),
        CASE
          WHEN pg_input_is_valid(COALESCE(current_setting('request.jwt.claims', true), ''), 'jsonb')
          THEN current_setting('request.jwt.claims', true)::jsonb ->> 'role'
          ELSE NULL
        END
      ) = 'service_role'
      OR auth.uid() = p_viewer_id,
      FALSE
    )
    AND (
      p_target_user_id = p_viewer_id
      OR EXISTS (
        SELECT 1
        FROM public.project_members mgr
        JOIN public.project_members member
          ON member.project_id = mgr.project_id
        WHERE mgr.user_id = p_viewer_id
          AND mgr.role = 'manager'
          AND member.user_id = p_target_user_id
      )
    );
$$;

-- Re-assert least-privilege EXECUTE grants on the 4 helpers (blocks PUBLIC & anon).
REVOKE ALL ON FUNCTION public.is_project_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_project_member(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.has_project_role(UUID, UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_project_role(UUID, UUID, TEXT[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_assigned_worker(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_worker(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_view_profile(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID, UUID) TO authenticated, service_role;

-- 2. Revoke default PUBLIC / anon / authenticated EXECUTE on all 10 trigger functions.
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_profile_privilege_escalation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_site_coordinate_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ensure_milestone_site_project() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_direct_milestone_status_tampering() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ensure_assignment_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_milestone_history_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_penalty_history_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_notification_recipient_update() FROM PUBLIC, anon, authenticated;
