# AuditTrail — Database Verification & Migration Compatibility Runbook

> **Live Supabase & Deployment Status (Updated 2026-12-26):**
> - **H1 Read-Only Inspection — `COMPLETED`:** Production (`rtvsljzrxggxfayqngse`) was initially inspected as **Case 2 legacy schema** (`profiles.role`, `sites`, `milestones.due_date`, `photos`; `4` functions; `17` RLS policies; `auth.users=6`, `auth.identities=6`, `profiles=6`, `sites/milestones/photos=0`, `storage.buckets/objects=0`).
> - **H2 External Tier-1 Backup — `VERIFIED PASS` (Re-Verified 2026-12-26):** Plain-SQL logical export at `E:\AuditTrail-Backups\h2_20261222_192641_0335b9d1` (`--no-owner --no-acl`). `E:\` was initially inaccessible on 2026-12-26, then manually unlocked and re-verified read-only: **`19/19` files readable, `18/18` `SHA256SUMS.txt` checksums passing**, `17/17` manifest sizes/hashes matching (Checkpoints `0A`/`0B`/`0C` and `15` `exact_restore_grant_sql` statements stored separately in companion ACL snapshot).
> - **Live Read-Only Pre-Checks (`0A`, `0B`, `0C` / Query 5, `pg_default_acl`) — `COMPLETED PASS` (2026-12-24):** **PostgreSQL `17.12`** (`server_version_num = 170012`); `postgis 3.3.7` & `pgcrypto 1.3` live in `extensions`; `0` `storage.objects` policies; `on_auth_user_created` active (`tgenabled='O'`).
> - **Isolated PG `17.12` + PostGIS `3.7.0` Scratch Verification (`audittrail_scratch_0013` on `127.0.0.1:5434`, 2026-12-25) — `COMPLETED PASS` (`0001`–`0013`):** Restored H2 USB backup read-only (`6/6/6/0/0/0`, `USB_SHA256SUMS: 18/18`), mirrored live `pg_default_acl` (`Dxtm`, no default `arwd`), ran `STEP A`, `CP1`, `0001`–`0013` individually, `STEP B`, `CP2A`–`2F` (`19/19` RLS tables, `33/33` functions ACL, `0` violations incl. PG17 `MAINTAIN`), `12/12` SQL role security tests (`anon`/`client`/`worker`/`manager`/`service_role`), and `0013` Part E rollback + re-apply. **Real catch documented:** `0001` uses unqualified `GEOGRAPHY(POINT, 4326)`; if `extensions` is absent from session `search_path`, wrap `0001` with `SET LOCAL search_path = public, extensions;` inside `BEGIN; ... COMMIT;` (`0002`–`0013` passed under default `"$user", public`). *(Migration `0014` was added afterward and verified via unit tests + manual Staging execution.)*
> - **Production DB (`rtvsljzrxggxfayqngse`):** `STEP A`, migrations **`0001`–`0013`**, and `STEP B` were executed manually and post-migration checkpoints `2A`–`2F` passed. **Migration `0014` has NOT yet been applied on Production.**
> - **Staging DB (`ipsqjdyceqdxirsxgsbj`):** Migrations **`0001`–`0014`** applied and verified with synthetic demo data (`16/16` RLS tables, private `evidence` bucket, 3 demo accounts).
> - **Vercel Deployment & Email Status:** Preview (`b/docs-and-demo-prep`) points to isolated Staging (`GET /api/health` HTTP `200`, `supabaseConfigured: true`, `serviceRoleConfigured: true`, `appUrlConfigured: true`, `resendConfigured: false`). Production (`https://audittrail-one.vercel.app`) is **still serving legacy `cdfdfc3` (PR #1)** — `/api/health` returned HTTP `404` HTML on 2026-12-26 until a verified merge to `main`. `RESEND_API_KEY`/`EMAIL_FROM` are absent in both environments, and Supabase Auth custom SMTP had placeholder credentials earlier (unverified).
> - **Pending Production Gates:** Apply **`0014`** manually on `rtvsljzrxggxfayqngse` (plus bootstrap the initial owner `admin` account), run HTTP PostgREST JWT tests post-`0014`, configure SMTP/Resend, and merge `b/docs-and-demo-prep` → `main`. Never execute destructive `DROP TABLE`, `TRUNCATE`, or `db reset` commands against live data.

---

## 1. Prerequisites, Verified Backup Format & Restore Limitations

Supabase Free Tier does **not** include automatic Point-in-Time Recovery (PITR). Before running any migration on `rtvsljzrxggxfayqngse` (or any live Supabase instance), maintain verified external backups **outside** the Git working tree (on an encrypted drive such as BitLocker To Go):

### 1.1 Verified Selective Tier-1 Backup Scope (H2 Plain-SQL Logical Export)

The approved H2 Tier-1 backup uses **plain-SQL logical exports** via PostgreSQL 17.12 CLI tools over the Supabase Session Pooler (`--no-owner --no-acl`, `--column-inserts`), **not** a compressed `--format=custom` archive or full platform snapshot:

1. **`public` Schema & Data:** Plain-SQL schema DDL (`01_public_schema.sql`) and `public` data exports covering legacy `profiles`, `sites`, `milestones`, and `photos` (`0` rows in `sites`/`milestones`/`photos`, `6` rows in `profiles`).
2. **Targeted Auth Tables & Trigger Metadata:** Data-only exports specifically for `auth.users` (`6` rows) and `auth.identities` (`6` rows), plus extracted `on_auth_user_created` trigger DDL and catalog JSON metadata (`tgenabled` state preserved for verification). Does **not** dump the entire managed `auth` schema (`--schema=auth` contains Supabase-managed internals, sessions, refresh tokens, and migrations).
3. **Storage Metadata & Objects (Tier 2 — Separate Optional Scope):** H1 and H2 confirmed **`0` buckets and `0` objects** in `storage.buckets` / `storage.objects`. Managed `storage` schema DDL and binary files are **not** included in the Tier-1 export; if buckets/objects are added later, export objects separately before changing bucket policies.
4. **PostGIS & Extensions:** Confirm `postgis` (and `pgcrypto`, if present) in Supabase **Database → Extensions** (and via Checkpoint `0A` / Query 5 below).

### 1.2 Explicit Backup & Restore Limitations

- **Not a Complete Supabase Backup:** `--no-owner --no-acl` excludes database roles, object ownership, `GRANT`/`REVOKE` ACLs, Supabase Auth configuration/secrets/SMTP/OAuth settings, Edge Functions, managed `auth`/`storage`/`realtime` internals, and `supabase_migrations` history.
- **Multi-Snapshot Consistency:** Separate `pg_dump` invocations constitute a **multi-snapshot logical export**, not a single atomic point-in-time snapshot; matching source row counts detect drift only and do not guarantee record-level point-in-time equivalence.
- **ACL Snapshot Mandatory Before `STEP A`:** Because `--no-owner --no-acl` omits grants, run **Checkpoint `0B`** (`aclexplode` query) in Supabase SQL Editor and store its complete output outside Git before executing `STEP A`.
- **Isolated Restore Test Note:** Full isolated PG `17.12` + PostGIS `3.7.0` restore verification succeeded in `audittrail_scratch_0013` (2026-12-25) for `0001`–`0013`; `E:\` was initially inaccessible on 2026-12-26, then manually unlocked and re-verified (`19/19` files readable, `18/18` SHA-256 checksums passing).

---

## 2. Read-Only Live Inspection (`SELECT`-Only Queries)

Run these queries in **Supabase Dashboard → SQL Editor** first to determine whether your database is clean, modern, or contains legacy `origin/rida-database:schema.sql` tables:

### Query 1 — Existing `public` Tables & Columns

```sql
SELECT
  t.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default
FROM information_schema.tables AS t
JOIN information_schema.columns AS c
  ON c.table_schema = t.table_schema
 AND c.table_name = t.table_name
WHERE t.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name, c.ordinal_position;
```

### Query 2 — Migration History & Installed RPCs

```sql
SELECT
  table_schema,
  table_name
FROM information_schema.tables
WHERE table_schema IN ('supabase_migrations', 'public')
  AND table_name IN ('schema_migrations', 'projects', 'submissions', 'penalty_assessment_history');

SELECT
  routine_name,
  security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'create_project_with_owner',
    'create_site_with_point',
    'create_submission_atomic',
    'review_milestone_atomic',
    'upsert_penalty_assessment_atomic',
    'get_client_approved_evidence',
    'get_client_approved_evidence_records',
    'get_client_single_approved_evidence'
  )
ORDER BY routine_name;
```

*(If `supabase_migrations.schema_migrations` appears above, also run `SELECT * FROM supabase_migrations.schema_migrations ORDER BY version ASC;`.)*

### Query 3 — Auth User Count & Missing Profiles

```sql
SELECT
  COUNT(*) AS total_auth_users,
  COUNT(*) FILTER (WHERE deleted_at IS NULL) AS active_auth_users,
  COUNT(*) FILTER (WHERE email_confirmed_at IS NOT NULL) AS confirmed_auth_users
FROM auth.users;
```

*(If Query 1 showed `public.profiles`, check missing profile rows without printing emails:)*

```sql
SELECT
  COUNT(*) AS active_auth_users,
  COUNT(p.id) AS users_with_profile,
  COUNT(*) FILTER (WHERE p.id IS NULL) AS auth_users_missing_profile
FROM auth.users AS u
LEFT JOIN public.profiles AS p
  ON p.id = u.id
WHERE u.deleted_at IS NULL;
```

### Query 4 — Storage Buckets & Object Counts

```sql
SELECT
  b.id AS bucket_id,
  b.name AS bucket_name,
  b.public,
  b.file_size_limit,
  b.allowed_mime_types,
  COUNT(o.id) AS object_count
FROM storage.buckets AS b
LEFT JOIN storage.objects AS o
  ON o.bucket_id = b.id
GROUP BY b.id, b.name, b.public, b.file_size_limit, b.allowed_mime_types
ORDER BY b.id;
```

### Query 5 — Extensions & Pre-Existing `storage.objects` Policies

```sql
SELECT
  extname,
  extnamespace::regnamespace AS ext_schema,
  extversion
FROM pg_extension
WHERE extname IN ('postgis', 'pgcrypto')
ORDER BY extname;

SELECT
  policyname,
  cmd,
  roles,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
ORDER BY policyname;
```

*(Confirm `postgis` is installed — commonly under `extensions` — and verify zero stray permissive `storage.objects` policies grant `anon`/`public` access to `'evidence'`.)*

---

## 3. Decision Matrix & Exact Migration Order

- **Case 1 — Empty / Clean Database (`public` has only `spatial_ref_sys`):**
  1. Skip `STEP A` and apply `0001` through `0014` in strict numeric order.
  2. If `auth.users` existed beforehand (`active_auth_users > 0`), run `STEP B` from [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) after `0001`–`0014`.
- **Case 2 — Legacy `schema.sql` Detected (`profiles.role`, `sites` missing `project_id`, `milestones.due_date`, or `photos`):**
  1. Run read-only **Checkpoints `0A` (PG version & extensions), `0B` (`aclexplode` live ACL snapshot exported outside Git), & `0C` (`storage.objects` policies & `pg_default_acl`)** in Supabase SQL Editor first (`--no-owner --no-acl` omits grants from the backup dump).
  2. Pause new user signups before `STEP A` and keep them paused until `0001` replaces legacy `handle_new_user()` (authenticated `profiles` reads/updates temporarily fail in that window).
  3. Run `STEP A (PRE-0001)` of [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) (`lines 29–321` as-is — already wrapped in `BEGIN; ... COMMIT;`; do **not** double-wrap). It renames `role` → nullable `legacy_schema_role` + adds `account_role`, drops obsolete legacy profile policies including `profiles_select` and `profiles_update_own`, archives `sites`/`milestones`/`photos` as `legacy_*_backup` with RLS + `REVOKE ALL`, renames colliding indexes/PKs, and checks & revokes both `public.current_user_role()` and `public.get_my_role()`.
  4. Inspect Manual Verification Point 1 before continuing (if verification fails, stop and roll back `STEP A` — restoring exact `0B` ACLs on all `6` objects including `public.profiles` — instead of running `0001`).
  5. Apply migrations `0001` through `0014` sequentially, wrapping **each individual file** in `BEGIN; ... COMMIT;` (if Checkpoint `0A` `session_search_path` omits `extensions`, include `SET LOCAL search_path = public, extensions;` inside `0001`'s transaction wrapper for unqualified `GEOGRAPHY(POINT, 4326)`; `0002`–`0013` already include explicit `SET search_path = public, extensions` on all PostGIS functions and passed under default `"$user", public`).
  6. Run `STEP B (POST-0001)` of [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) (`lines 338–385` as-is — already wrapped in `BEGIN; ... COMMIT;`; do **not** double-wrap) and verify `missing_profiles = 0`.
- **Case 3 — Partial Modern Schema (`0001`–`0008` through `0001`–`0013` already applied):**
  1. **Do NOT re-run `0001` or `0007` verbatim** (`CREATE POLICY` statements without `DROP POLICY IF EXISTS` fail on repeat runs).
  2. Apply only the remaining migrations (through `0014` — **currently Production `rtvsljzrxggxfayqngse` needs `0014` only**) and `STEP B` if any `auth.users` lack profiles.

### Migration Sequence (`supabase/migrations/`)

1. `0001_core_schema_and_rls.sql` (`15` core RLS tables, private `evidence` bucket, triggers)
2. `0002_rpc_locking_geofence_phash.sql`
3. `0003_site_helpers_and_views.sql`
4. `0004_worker_submission_rpc.sql`
5. `0005_duplicate_detection_race_safety.sql`
6. `0006_manager_review_locking_and_helpers.sql`
7. `0007_weather_penalties_notifications.sql` (`16th` RLS table `penalty_assessment_history`, weather/penalty RPCs, notifications)
8. `0008_client_portal_privacy_rpcs.sql` (`service_role`-only Client approved-evidence RPCs)
9. `0009_revoke_legacy_client_evidence_rpc.sql` (revokes `PUBLIC`, `authenticated`, `anon` execute on `0002`'s legacy `get_client_approved_evidence(UUID)`)
10. `0010_harden_rls_helpers_and_policies.sql` (revokes `PUBLIC`/`anon` execute on the 4 `0001` RLS helper functions while preserving `authenticated`/`service_role`, pins `search_path = public` on 8 trigger functions, adds DB-level `user_id <> auth.uid()` manager self-demotion guard on `project_members`, and aligns `notifications_update_own_read_at` with `is_project_member`)
11. `0011_explicit_role_grants.sql` (revokes all default privileges including excess `Dxtm` [`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` — removed via PG16/17-compatible `REVOKE ALL`] from `PUBLIC`, `anon`, `authenticated`, and `service_role` across all 16 tables and `api_rate_limits_id_seq`, then grants explicit DML + sequence `USAGE`/`SELECT` to `service_role` and exact least-privilege DML per table to `authenticated`)
12. `0012_harden_rls_helper_auth_checks.sql` (guards the 4 `SECURITY DEFINER` RLS helpers so non-`service_role` callers may query only `auth.uid()` — blocking arbitrary user-ID probing via PostgREST — re-asserts `PUBLIC`/`anon` revocation, and revokes `PUBLIC`/`anon`/`authenticated` `EXECUTE` on all 10 `RETURNS TRIGGER` functions)
13. `0013_database_level_privacy_hardening.sql` (tightens `milestones_select_scoped`, `sites_select_members`, and `project_policies_select_members` to prevent direct PostgREST exposure of internal review notes, hidden site GPS/EWKB coordinates, and policy thresholds; masks `get_project_sites` in SQL by `client_can_view_gps`; and adds `get_client_project_milestones`, `get_client_project_policies`, and `get_worker_project_policy` with `REVOKE ALL ... FROM PUBLIC, anon`)
14. `0014_restrict_project_creation_to_managers_and_admins.sql` (Option A strict role provisioning: updates `create_project_with_owner` to allow only `profiles.account_role = 'admin'` or an existing `project_members.role = 'manager'`, runs `REVOKE ALL ... FROM PUBLIC, anon`, and grants `EXECUTE` to `authenticated` — **applied on Staging `ipsqjdyceqdxirsxgsbj`, NOT yet applied on Production `rtvsljzrxggxfayqngse`**)

---

## 4. Post-Migration Verification

1. Confirm all `16` public tables report `rowsecurity = true` (`pg_tables`), and any `legacy_*_backup` tables report `rowsecurity = true` with `0` policies in `pg_policies`.
2. Confirm `storage.buckets` `'evidence'` has `public = false` and `file_size_limit = 5242880` (`5 MiB`), with `0` permissive `storage.objects` policies granting `anon`/`public` access.
3. Confirm `is_project_member`, `has_project_role`, `is_assigned_worker`, and `can_view_profile` deny `PUBLIC`/`anon` execute while allowing `authenticated` and `service_role`; confirm legacy `get_client_approved_evidence(UUID)` denies `PUBLIC`, `authenticated`, and `anon`.
4. In **Supabase Authentication → URL Configuration**, set **Site URL** to `https://audittrail-one.vercel.app` and add `https://audittrail-one.vercel.app/auth/callback` under **Redirect URLs**.
5. Verify `GET /api/health` on production returns `supabaseConfigured: true`, `serviceRoleConfigured: true`, and `appUrlConfigured: true`.

---

## 5. Rollback Limitations & Documented Design Notes

- **Live Rollback vs. Isolated Restore:** Pre-`0001` `STEP A` changes are reversible via a targeted live rollback script using the exact saved **Checkpoint `0B`** `exact_restore_grant_sql` output (plus restoring legacy column names, constraints, indexes, and policies). **Do NOT treat Tier-1 backup files (`01_public_schema.sql` or `_restore_*.sql` wrappers) as direct live rollback scripts** — they are intended for clean, **isolated** PostgreSQL 17 restore environments only.
- **Maintenance Window:** `STEP A` renames `public.profiles.role` to `legacy_schema_role`, which causes legacy `public.handle_new_user()` to fail on new signups until `0001` commits. Keep signups paused across `STEP A` → `0001`, and expect temporary authenticated `profiles` read/update errors during that gap.
- **Email-Required Signup Assumption (`0001`):** `public.handle_new_user()` inserts `NEW.email` into `public.profiles.email` (`NOT NULL UNIQUE`); keep email Auth enabled and do not allow email-less anonymous/phone-only signups without updating `handle_new_user()`.
- **Tiered Evidence Upload Limits (Intentional):** Application validation caps uploads at `4 MiB` (`lib/server/image-validation.ts`), private `evidence` bucket enforces `5 MiB` (`5242880` bytes), and `public.submissions.file_size_bytes` allows up to `10 MiB` (`10485760` bytes) as an upper schema ceiling.
- **Helper Probing Guard, DB-Level Privacy & Project Creation Guard (`0012`–`0014`):** The 4 `0001` RLS helpers remain callable by `authenticated` sessions via PostgREST for RLS evaluation; `0012` restricts non-`service_role` callers strictly to `auth.uid()`. `0013` removes direct Client `SELECT` on `milestones`/`sites` and non-Manager `SELECT` on `project_policies`, enforces `client_can_view_gps` inside `get_project_sites`, and routes scoped reads through `get_client_project_milestones`, `get_client_project_policies`, and `get_worker_project_policy` (applied on Staging and Production). `0014` restricts `create_project_with_owner` to `profiles.account_role = 'admin'` or existing `project_members.role = 'manager'` (**applied on Staging `ipsqjdyceqdxirsxgsbj`; NOT yet applied on Production `rtvsljzrxggxfayqngse`**; real HTTP PostgREST JWT tests post-`0014` on Production are still pending).
- **Client Penalty Read Scope:** Direct `SELECT` on `penalty_assessments` and `penalty_assessment_history` is granted to `client` members **only** when `project_policies.client_can_view_penalties = TRUE` (default `FALSE`); raw `submissions` and `storage_path` are never exposed to `client` queries.
