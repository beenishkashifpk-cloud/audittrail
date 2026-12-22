# AuditTrail — Database Verification & Migration Compatibility Runbook

> **Live Supabase Status (`rtvsljzrxggxfayqngse`):**
> - **H1 Read-Only Inspection — `COMPLETED`:** Live database confirmed as **Case 2 legacy schema** (`profiles.role`, `sites`, `milestones.due_date`, `photos`; `4` functions; `17` RLS policies; `auth.users=6`, `auth.identities=6`, `profiles=6`, `sites/milestones/photos=0`, `storage.buckets/objects=0`).
> - **H2 External Tier-1 Backup — `VERIFIED PASS` (Selective Scope Only):** Plain-SQL logical export verified read-only at `E:\AuditTrail-Backups\h2_20261222_192641_0335b9d1` (`19/19` artifacts, `18/18` `SHA256SUMS.txt` checksums matched, `17/17` manifest payload entries matched, row counts matched, `21/21` ACL targets exact). Exported with `--no-owner --no-acl` (omits roles, ownership, `GRANT`/`REVOKE` ACLs, and Storage DDL/binaries); **multi-snapshot logical export, not a complete platform backup**.
> - **Pending Gates (NOT Yet Executed):** Isolated PostgreSQL 17 restore test, Supabase SQL Editor **Checkpoints `0A` & `0B`** (live `aclexplode` ACL snapshot saved outside Git), `STEP A`, migrations `0001`–`0009`, and `STEP B`. Never execute destructive `DROP TABLE`, `TRUNCATE`, or `db reset` commands against live data.

---

## 1. Prerequisites & Backup Plan (Required Before Any Live SQL)

Supabase Free Tier does **not** include automatic Point-in-Time Recovery (PITR). Before running any migration on `rtvsljzrxggxfayqngse` (or any live Supabase instance), capture local backups **outside** the Git working tree:

1. **Schema & `public` Data:**
   - Export schema-only DDL (`pg_dump --schema-only --schema=public`) and full compressed custom dump (`pg_dump --format=custom --no-owner --no-privileges`) covering `public` and `supabase_migrations`.
2. **Auth Identities (`auth` schema):**
   - Export `pg_dump --schema=auth --data-only` so `auth.users` UUIDs, emails, `auth.identities`, and password hashes are preserved.
3. **Storage Metadata & Binary Objects:**
   - Export `pg_dump --schema=storage` (`storage.buckets`, `storage.objects`) and download any existing objects from buckets before applying bucket policy updates.
4. **PostGIS Extension:** Confirm `postgis` is enabled in Supabase (**Database → Extensions**).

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

---

## 3. Decision Matrix & Exact Migration Order

- **Case 1 — Empty / Clean Database (`public` has only `spatial_ref_sys`):**
  1. Skip `STEP A` and apply `0001` through `0009` in strict numeric order.
  2. If `auth.users` existed beforehand (`active_auth_users > 0`), run `STEP B` from [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) after `0001`.
- **Case 2 — Legacy `schema.sql` Detected (`profiles.role`, `sites` missing `project_id`, `milestones.due_date`, or `photos`):**
  1. Run read-only **Checkpoints `0A` (extensions) & `0B` (`aclexplode` live ACL snapshot exported outside Git)** in Supabase SQL Editor first (`--no-owner --no-acl` omits grants from the backup dump).
  2. Pause new user signups before `STEP A` and keep them paused until `0001` replaces legacy `handle_new_user()` (authenticated `profiles` reads/updates temporarily fail in that window).
  3. Run `STEP A (PRE-0001)` of [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) (`lines 29–321` as-is — already wrapped in `BEGIN; ... COMMIT;`; do **not** double-wrap). It renames `role` → nullable `legacy_schema_role` + adds `account_role`, drops obsolete legacy profile policies including `profiles_select` and `profiles_update_own`, archives `sites`/`milestones`/`photos` as `legacy_*_backup` with RLS + `REVOKE ALL`, renames colliding indexes/PKs, and checks & revokes both `public.current_user_role()` and `public.get_my_role()`.
  4. Inspect Manual Verification Point 1 before continuing (if verification fails, stop and roll back `STEP A` instead of running `0001`).
  5. Apply migrations `0001` through `0009` sequentially, wrapping **each individual file** in `BEGIN; ... COMMIT;` (all PostGIS-using functions include `SET search_path = public, extensions` for Supabase `extensions`-schema compatibility).
  6. Run `STEP B (POST-0001)` of [supabase/pre_migration_compat.sql](../supabase/pre_migration_compat.sql) (`lines 338–385` as-is — already wrapped in `BEGIN; ... COMMIT;`; do **not** double-wrap) and verify `missing_profiles = 0`.
- **Case 3 — Partial Modern Schema (`0001`–`0008` already applied):**
  1. **Do NOT re-run `0001` or `0007` verbatim** (`CREATE POLICY` statements without `DROP POLICY IF EXISTS` fail on repeat runs).
  2. Apply only the remaining migrations (such as `0009_revoke_legacy_client_evidence_rpc.sql`) and `STEP B` if any `auth.users` lack profiles.

### Migration Sequence (`supabase/migrations/`)

1. `0001_core_schema_and_rls.sql` (15 core RLS tables, private `evidence` bucket, triggers)
2. `0002_rpc_locking_geofence_phash.sql`
3. `0003_site_helpers_and_views.sql`
4. `0004_worker_submission_rpc.sql`
5. `0005_duplicate_detection_race_safety.sql`
6. `0006_manager_review_locking_and_helpers.sql`
7. `0007_weather_penalties_notifications.sql` (16th RLS table `penalty_assessment_history`, weather/penalty RPCs, notifications)
8. `0008_client_portal_privacy_rpcs.sql` (`service_role`-only Client approved-evidence RPCs)
9. `0009_revoke_legacy_client_evidence_rpc.sql` (revokes `PUBLIC`, `authenticated`, `anon` execute on `0002`'s legacy `get_client_approved_evidence(UUID)`)

---

## 4. Post-Migration Verification

1. Confirm all `16` public tables report `rowsecurity = true` (`pg_tables`), and any `legacy_*_backup` tables report `rowsecurity = true` with `0` policies in `pg_policies`.
2. Confirm `storage.buckets` `'evidence'` has `public = false`.
3. In **Supabase Authentication → URL Configuration**, set **Site URL** to `https://audittrail-one.vercel.app` and add `https://audittrail-one.vercel.app/auth/callback` under **Redirect URLs**.
4. Verify `GET /api/health` on production returns `supabaseConfigured: true`, `serviceRoleConfigured: true`, and `appUrlConfigured: true`.
