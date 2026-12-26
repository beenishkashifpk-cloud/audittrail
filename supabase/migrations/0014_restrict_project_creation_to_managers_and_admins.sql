-- ============================================================================
-- AuditTrail Migration 0014: Restrict Project Creation to Managers & Admins
-- Enforces Option A (Strict Role Provisioning) at the PostgreSQL RPC boundary.
-- Unassigned public signups ('member' with zero memberships), Workers, and
-- Clients cannot call create_project_with_owner to grant themselves Manager.
-- ============================================================================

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
  v_authorized BOOLEAN := FALSE;
  v_project public.projects;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_user_id
      AND p.account_role = 'admin'
  ) OR EXISTS (
    SELECT 1
    FROM public.project_members pm
    WHERE pm.user_id = v_user_id
      AND pm.role = 'manager'
  )
  INTO v_authorized;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Only authorized managers or administrators can create projects'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.projects (name, code, description, created_by)
  VALUES (
    trim(p_name),
    NULLIF(trim(COALESCE(p_code, '')), ''),
    NULLIF(trim(COALESCE(p_description, '')), ''),
    v_user_id
  )
  RETURNING * INTO v_project;

  INSERT INTO public.project_policies (project_id, updated_by)
  VALUES (v_project.id, v_user_id);

  INSERT INTO public.project_members (project_id, user_id, role, added_by)
  VALUES (v_project.id, v_user_id, 'manager', v_user_id);

  RETURN v_project;
END;
$$;

REVOKE ALL ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) TO authenticated;
