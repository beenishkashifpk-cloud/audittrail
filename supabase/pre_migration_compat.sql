-- ============================================================================
-- AuditTrail Non-Destructive Compatibility Helper (PRE-0001 & POST-0001)
--
-- Purpose:
--   Safely prepares a Supabase PostgreSQL database that may already contain
--   legacy `origin/rida-database:schema.sql` tables or pre-existing `auth.users`
--   WITHOUT dropping tables, truncating rows, or losing Auth identities.
--
-- Prerequisites:
--   1. Run the read-only SQL inspection queries first to verify live state.
--   2. Capture full local backups (`public`, `auth`, `storage` objects + schemas).
--   3. Confirm `postgis` extension is enabled.
--
-- Exact Execution Order:
--   1. Run STEP A (PRE-0001) below in Supabase SQL Editor.
--      (Safe on empty DBs, legacy `schema.sql` DBs, and modern `0001` DBs.)
--   2. Inspect the notices/verification query output before continuing.
--   3. Apply `supabase/migrations/0001` through `0013` sequentially.
--   4. Run STEP B (POST-0001) below (or re-run this script after `0001`) to
--      backfill any pre-existing `auth.users` missing `public.profiles` rows.
-- ============================================================================

-- ============================================================================
-- STEP A (PRE-0001): Legacy Schema Compatibility, Policy Lockdown & Index Rename
-- - Never creates `0001` tables or inserts into `public.profiles` before `0001`.
-- - Never drops tables or deletes rows.
-- - Safe and idempotent if re-run accidentally.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_policy_rec RECORD;
  v_legacy_fn RECORD;
  v_fn_oid OID;
  v_deps TEXT;
BEGIN
  -- A1. Migrate legacy `public.profiles.role` -> `legacy_schema_role` + `account_role`
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'role'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'account_role'
    ) THEN
      RAISE EXCEPTION 'Legacy profiles conflict: both role and account_role exist; inspect manually before continuing.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = 'legacy_schema_role'
    ) THEN
      RAISE EXCEPTION 'Legacy profiles conflict: both role and legacy_schema_role exist; inspect manually before continuing.';
    END IF;

    -- Preserve all existing values in `legacy_schema_role` while allowing `0001`
    -- `handle_new_user()` inserts (which only set `account_role`) to succeed.
    ALTER TABLE public.profiles RENAME COLUMN role TO legacy_schema_role;
    ALTER TABLE public.profiles ALTER COLUMN legacy_schema_role DROP NOT NULL;

    ALTER TABLE public.profiles
      ADD COLUMN account_role TEXT NOT NULL DEFAULT 'member'
      CHECK (account_role IN ('member', 'admin'));
  ELSIF EXISTS (
    -- If `legacy_schema_role` already exists from an earlier partial run, ensure NULLs are allowed
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'legacy_schema_role'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.profiles ALTER COLUMN legacy_schema_role DROP NOT NULL;
  END IF;

  -- Clean confirmed obsolete `schema.sql` policies on `public.profiles`
  -- independently of whether `profiles.role` was renamed in this run (never drops `0001` policies).
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
    DROP POLICY IF EXISTS "Users can view their own profile, managers/clients view all" ON public.profiles;
    DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
    DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

    FOR v_policy_rec IN
      SELECT schemaname, tablename, policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'profiles'
        AND policyname NOT IN ('profiles_select_scoped', 'profiles_update_own_safe')
        AND (
          COALESCE(qual, '') ~* '\m(current_user_role|get_my_role)\M'
          OR COALESCE(with_check, '') ~* '\m(current_user_role|get_my_role)\M'
        )
    LOOP
      EXECUTE format(
        'DROP POLICY IF EXISTS %I ON %I.%I;',
        v_policy_rec.policyname,
        v_policy_rec.schemaname,
        v_policy_rec.tablename
      );
    END LOOP;
  END IF;

  -- A2. Non-destructively archive legacy `photos` table (if present) -> `legacy_photos_backup`
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = 'photos'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_photos_backup'
    ) THEN
      RAISE EXCEPTION 'Conflict: both public.photos and public.legacy_photos_backup exist; inspect manually before continuing.';
    END IF;
    ALTER TABLE public.photos RENAME TO legacy_photos_backup;
  END IF;

  -- A3. Non-destructively archive legacy `milestones` lacking `project_id` -> `legacy_milestones_backup`
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = 'milestones'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'milestones' AND column_name = 'project_id'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_milestones_backup'
    ) THEN
      RAISE EXCEPTION 'Conflict: both legacy public.milestones and public.legacy_milestones_backup exist; inspect manually.';
    END IF;
    ALTER TABLE public.milestones RENAME TO legacy_milestones_backup;
  END IF;

  -- A4. Non-destructively archive legacy `sites` lacking `project_id` -> `legacy_sites_backup`
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name = 'sites'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sites' AND column_name = 'project_id'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_sites_backup'
    ) THEN
      RAISE EXCEPTION 'Conflict: both legacy public.sites and public.legacy_sites_backup exist; inspect manually.';
    END IF;
    ALTER TABLE public.sites RENAME TO legacy_sites_backup;
  END IF;

  -- A5. Rename colliding PK constraints & indexes attached to backup tables so `0001`
  -- creates fresh primary keys and indexes (`sites_pkey`, `milestones_pkey`,
  -- `idx_sites_location`, `idx_milestones_site_id`) cleanly on the new tables.
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('public.legacy_sites_backup') AND conname = 'sites_pkey'
  ) THEN
    ALTER TABLE public.legacy_sites_backup RENAME CONSTRAINT sites_pkey TO legacy_sites_backup_pkey;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('public.legacy_milestones_backup') AND conname = 'milestones_pkey'
  ) THEN
    ALTER TABLE public.legacy_milestones_backup RENAME CONSTRAINT milestones_pkey TO legacy_milestones_backup_pkey;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('public.legacy_photos_backup') AND conname = 'photos_pkey'
  ) THEN
    ALTER TABLE public.legacy_photos_backup RENAME CONSTRAINT photos_pkey TO legacy_photos_backup_pkey;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_sites_backup' AND indexname = 'idx_sites_location'
  ) THEN
    ALTER INDEX public.idx_sites_location RENAME TO idx_legacy_sites_backup_location;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_milestones_backup' AND indexname = 'idx_milestones_site_id'
  ) THEN
    ALTER INDEX public.idx_milestones_site_id RENAME TO idx_legacy_milestones_backup_site_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_milestones_backup' AND indexname = 'idx_milestones_status'
  ) THEN
    ALTER INDEX public.idx_milestones_status RENAME TO idx_legacy_milestones_backup_status;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_photos_backup' AND indexname = 'idx_photos_milestone_id'
  ) THEN
    ALTER INDEX public.idx_photos_milestone_id RENAME TO idx_legacy_photos_backup_milestone_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_photos_backup' AND indexname = 'idx_photos_uploaded_by'
  ) THEN
    ALTER INDEX public.idx_photos_uploaded_by RENAME TO idx_legacy_photos_backup_uploaded_by;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_photos_backup' AND indexname = 'idx_photos_file_hash'
  ) THEN
    ALTER INDEX public.idx_photos_file_hash RENAME TO idx_legacy_photos_backup_file_hash;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'legacy_photos_backup' AND indexname = 'idx_photos_phash'
  ) THEN
    ALTER INDEX public.idx_photos_phash RENAME TO idx_legacy_photos_backup_phash;
  END IF;

  -- A6. Lock down all archived `legacy_*_backup` tables against PostgREST / API reads or writes:
  -- enable RLS, drop all legacy policies (avoiding `current_user_role()` errors), and revoke table grants.
  IF to_regclass('public.legacy_sites_backup') IS NOT NULL THEN
    ALTER TABLE public.legacy_sites_backup ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.legacy_sites_backup FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.legacy_milestones_backup') IS NOT NULL THEN
    ALTER TABLE public.legacy_milestones_backup ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.legacy_milestones_backup FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.legacy_photos_backup') IS NOT NULL THEN
    ALTER TABLE public.legacy_photos_backup ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.legacy_photos_backup FROM PUBLIC, anon, authenticated;
  END IF;

  FOR v_policy_rec IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('legacy_sites_backup', 'legacy_milestones_backup', 'legacy_photos_backup')
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I;',
      v_policy_rec.policyname,
      v_policy_rec.schemaname,
      v_policy_rec.tablename
    );
  END LOOP;

  -- A7. Before revoking EXECUTE on legacy `public.current_user_role()` and `public.get_my_role()`,
  -- inspect ALL remaining policies, views, functions, and catalog dependencies so no unrelated
  -- RLS policy or database object is broken silently.
  FOR v_legacy_fn IN
    SELECT *
    FROM (VALUES
      ('public.current_user_role()', 'current_user_role'),
      ('public.get_my_role()', 'get_my_role')
    ) AS t(fn_sig, fn_ident)
  LOOP
    v_fn_oid := to_regprocedure(v_legacy_fn.fn_sig);
    IF v_fn_oid IS NOT NULL THEN
      SELECT string_agg(dep_desc, '; ' ORDER BY dep_desc)
      INTO v_deps
      FROM (
        SELECT pg_describe_object(d.classid, d.objid, d.objsubid) AS dep_desc
        FROM pg_depend AS d
        WHERE d.refobjid = v_fn_oid
          AND d.objid <> v_fn_oid
        UNION
        SELECT format('policy %I on %I.%I', p.policyname, p.schemaname, p.tablename) AS dep_desc
        FROM pg_policies AS p
        WHERE COALESCE(p.qual, '') ~* format('\m%s\M', v_legacy_fn.fn_ident)
           OR COALESCE(p.with_check, '') ~* format('\m%s\M', v_legacy_fn.fn_ident)
        UNION
        SELECT format('function %I.%I(%s)', n.nspname, pr.proname, oidvectortypes(pr.proargtypes)) AS dep_desc
        FROM pg_proc AS pr
        JOIN pg_namespace AS n ON n.oid = pr.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND pr.oid <> v_fn_oid
          AND COALESCE(pr.prosrc, '') ~* format('\m%s\M', v_legacy_fn.fn_ident)
      ) AS deps;

      IF v_deps IS NOT NULL THEN
        RAISE EXCEPTION 'Cannot revoke % safely because dependent object(s) still exist: %. Inspect and update or remove them manually before continuing.', v_legacy_fn.fn_sig, v_deps;
      END IF;

      IF v_legacy_fn.fn_sig = 'public.current_user_role()' THEN
        REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon, authenticated;
      ELSE
        REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon, authenticated;
      END IF;
    END IF;
  END LOOP;
END;
$$;

COMMIT;

-- ============================================================================
-- MANUAL VERIFICATION POINT 1 (Run SELECT before applying `0001`–`0013`):
-- Confirm no unexpected legacy table remains under `sites`, `milestones`, or
-- `photos`, and confirm `profiles` (if present) has nullable `legacy_schema_role`.
-- ============================================================================
-- SELECT table_name FROM information_schema.tables
-- WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
-- ORDER BY table_name;

-- ============================================================================
-- STEP B (POST-0001): Safe Idempotent Orphaned Auth User Profile Backfill
-- - Run AFTER `supabase/migrations/0001` through `0013` are applied.
-- - Guarded dynamically so accidental execution BEFORE `0001` safely no-ops
--   without parsing `public.profiles.account_role` prematurely.
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_backfilled INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'account_role'
  ) OR NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'projects'
  ) THEN
    RAISE NOTICE 'STEP B skipped cleanly: apply 0001_core_schema_and_rls.sql first, then re-run STEP B.';
    RETURN;
  END IF;

  EXECUTE $sql$
    INSERT INTO public.profiles (id, full_name, email, account_role)
    SELECT
      u.id,
      COALESCE(
        NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
        NULLIF(trim(split_part(COALESCE(u.email, ''), '@', 1)), ''),
        u.id::TEXT
      ),
      trim(u.email),
      'member'
    FROM auth.users AS u
    LEFT JOIN public.profiles AS p ON p.id = u.id
    WHERE u.deleted_at IS NULL
      AND u.email IS NOT NULL
      AND trim(u.email) <> ''
      AND p.id IS NULL
    ON CONFLICT DO NOTHING;
  $sql$;

  GET DIAGNOSTICS v_backfilled = ROW_COUNT;
  RAISE NOTICE 'STEP B complete: % orphaned auth.users profile row(s) backfilled.', v_backfilled;
END;
$$;

COMMIT;

-- ============================================================================
-- MANUAL VERIFICATION POINT 2 (Run SELECT after STEP B & `0001`–`0013`):
-- 1) Active Auth users missing profiles should equal 0.
-- 2) Archived backup tables (if created) must show `rowsecurity = true` and
--    0 rows in `pg_policies` for those backup table names.
-- ============================================================================
-- SELECT COUNT(*) FILTER (WHERE p.id IS NULL) AS missing_profiles
-- FROM auth.users AS u
-- LEFT JOIN public.profiles AS p ON p.id = u.id
-- WHERE u.deleted_at IS NULL;
