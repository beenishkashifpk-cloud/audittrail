-- ============================================================================
-- AuditTrail Migration 0010: Harden RLS Helper Grants, Trigger search_path,
-- Manager Self-Demotion RLS Guard & Notification Member-Scope Update Policy
--
-- Purely additive / idempotent hardening over migrations 0001-0009:
--   - Zero table drops, truncations, row deletions, or schema column changes.
--   - Safe for Case 1 (clean DB), Case 2 (post-STEP-A legacy DB), and Case 3
--     (modern DB already at 0001-0009).
-- ============================================================================

-- 1. Revoke default PUBLIC and anon EXECUTE on the 4 SECURITY DEFINER RLS helper
--    functions from 0001. Retain authenticated (required for RLS evaluation)
--    and service_role (used by server RPCs such as 0008).
--    NOTE: Moving these helpers out of `public` or enforcing p_user_id = auth.uid()
--    for non-service_role callers is tracked as a runtime-verified follow-up so
--    PostgREST cannot probe arbitrary UUID pairs from authenticated sessions.
REVOKE ALL ON FUNCTION public.is_project_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_project_member(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.has_project_role(UUID, UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_project_role(UUID, UUID, TEXT[]) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_assigned_worker(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_worker(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_view_profile(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID, UUID) TO authenticated, service_role;

-- 2. Pin immutable search_path on trigger functions that previously lacked one
--    (resolves PostgreSQL / Supabase Security Advisor function_search_path_mutable).
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.prevent_profile_privilege_escalation() SET search_path = public;
ALTER FUNCTION public.ensure_milestone_site_project() SET search_path = public;
ALTER FUNCTION public.prevent_direct_milestone_status_tampering() SET search_path = public;
ALTER FUNCTION public.ensure_assignment_integrity() SET search_path = public;
ALTER FUNCTION public.prevent_milestone_history_mutation() SET search_path = public;
ALTER FUNCTION public.prevent_penalty_history_mutation() SET search_path = public;
ALTER FUNCTION public.guard_notification_recipient_update() SET search_path = public;

-- 3. Enforce database-level manager self-demotion protection on project_members
--    UPDATE, matching project_members_delete_managers (0001) and the API-layer
--    CANNOT_DEMOTE_SELF guard (app/api/projects/[projectId]/members/route.ts).
DROP POLICY IF EXISTS "project_members_update_managers" ON public.project_members;
CREATE POLICY "project_members_update_managers"
  ON public.project_members FOR UPDATE TO authenticated
  USING (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND user_id <> auth.uid()
  )
  WITH CHECK (
    public.has_project_role(project_id, auth.uid(), ARRAY['manager'])
    AND user_id <> auth.uid()
  );

-- 4. Align notifications UPDATE policy with notifications_select_own_recipient
--    (0007) so removed project members cannot mutate read_at on former rows.
DROP POLICY IF EXISTS "notifications_update_own_read_at" ON public.notifications;
CREATE POLICY "notifications_update_own_read_at"
  ON public.notifications FOR UPDATE TO authenticated
  USING (
    recipient_user_id = auth.uid()
    AND public.is_project_member(project_id, auth.uid())
  )
  WITH CHECK (
    recipient_user_id = auth.uid()
    AND public.is_project_member(project_id, auth.uid())
  );
