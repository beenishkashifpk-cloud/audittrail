-- ============================================================================
-- AuditTrail Migration 0011: Explicit Least-Privilege Table & Sequence Grants
--
-- Why required (verified live on rtvsljzrxggxfayqngse via pg_default_acl):
--   Server version verified read-only: PostgreSQL 17.12 (server_version_num 170012).
--   Objects created by `postgres` in schema `public` default to:
--     tables:    anon/authenticated/service_role = Dxtm (NO arwd DML!)
--     sequences: postgres = rwU ONLY (NO service_role USAGE!)
--     functions: postgres = X ONLY (clean vanilla PG16/17 still grants PUBLIC EXECUTE)
--   Compatibility: `REVOKE ALL` removes `MAINTAIN` (`m`) natively on PostgreSQL 17+
--   without naming the PG17-only `MAINTAIN` keyword, so this file remains syntax-valid
--   on PostgreSQL 16 as well.
--   Because `service_role` has rolsuper=false (rolbypassrls=true), PostgreSQL
--   still enforces table & sequence GRANT checks on both `authenticated` and
--   `service_role`. Without these explicit grants, PostgREST and server-side
--   API calls fail with `permission denied for table ...`.
--
-- Purely additive / idempotent (zero table drops, truncations, or data edits).
-- Safe for Case 1 (clean DB), Case 2 (post-STEP-A legacy DB), and Case 3.
-- ============================================================================

-- 1. Remove default PUBLIC, anon, authenticated, and service_role privileges
--    (including TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) across all 16 tables
--    and the api_rate_limits sequence before granting exact least-privilege access.
REVOKE ALL ON TABLE
  public.profiles,
  public.projects,
  public.project_policies,
  public.project_members,
  public.sites,
  public.site_coordinate_history,
  public.milestones,
  public.milestone_assignments,
  public.submissions,
  public.milestone_status_history,
  public.weather_records,
  public.penalty_assessments,
  public.penalty_assessment_history,
  public.notifications,
  public.idempotency_keys,
  public.api_rate_limits
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON SEQUENCE public.api_rate_limits_id_seq
FROM PUBLIC, anon, authenticated, service_role;

-- 2. Grant full DML to server-only `service_role` on all 16 tables + rate-limit sequence.
--    (RLS policies remain bypassed only by `service_role`; never exposed to browser JS.)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.projects,
  public.project_policies,
  public.project_members,
  public.sites,
  public.site_coordinate_history,
  public.milestones,
  public.milestone_assignments,
  public.submissions,
  public.milestone_status_history,
  public.weather_records,
  public.penalty_assessments,
  public.penalty_assessment_history,
  public.notifications,
  public.idempotency_keys,
  public.api_rate_limits
TO service_role;

GRANT USAGE, SELECT ON SEQUENCE public.api_rate_limits_id_seq TO service_role;

-- 3. Grant exact least-privilege DML to `authenticated` matching RLS policies (0001-0010).
--    Server-only tables (`idempotency_keys`, `api_rate_limits`) stay revoked.
--    `anon` receives zero table grants.
GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.projects TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.project_policies TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_members TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sites TO authenticated;
GRANT SELECT ON TABLE public.site_coordinate_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.milestones TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.milestone_assignments TO authenticated;
GRANT SELECT ON TABLE public.submissions TO authenticated;
GRANT SELECT ON TABLE public.milestone_status_history TO authenticated;
GRANT SELECT ON TABLE public.weather_records TO authenticated;
GRANT SELECT ON TABLE public.penalty_assessments TO authenticated;
GRANT SELECT ON TABLE public.penalty_assessment_history TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;
