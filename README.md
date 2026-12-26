# AuditTrail

**Verifiable field evidence, PostGIS geofencing, server-side duplicate detection, atomic manager review locking, weather-aware penalties, and strict read-only client reporting for construction and solar-site milestones.**

AuditTrail separates system verification (`pending`, `passed`, `failed`, `needs_review`) from human manager review (`pending_review`, `approved`, `rejected`) and isolates three distinct role experiences: **Manager**, **Worker**, and **Client**.

---

## Tech Stack (Verified Against `package.json`)

- **Framework:** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true`, `proxy.ts`)
- **UI & Styling:** React `19.3.0`, TypeScript `5`, Tailwind CSS `4.3.3`, `lucide-react` `1.88.0`
- **Backend & Database:** `@supabase/ssr` `0.12.7`, `@supabase/supabase-js` `2.119.0`, PostgreSQL + PostGIS, private Supabase Storage (`evidence` bucket)
- **Validation & Imaging:** `zod` `4.6.7`, `sharp` `0.35.6` (64-bit DCT pHash `dct64-v1` + server image normalization)
- **Integrations:** Open-Meteo Archive & Forecast APIs (free non-commercial tier, CC BY 4.0 attribution), Resend Free Tier (email alerts with in-app notification fallback)
- **Testing:** Vitest `5.1.2` (`vitest.config.mts`)

---

## Quick Local Setup

### 1. Install Dependencies

```bash
npm install
```

*(On Windows PowerShell when script execution policy restricts `.ps1` shims, use `npm.cmd` and `npx.cmd`.)*

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`):

| Variable | Visibility | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase project anonymous/publishable key |
| `NEXT_PUBLIC_APP_URL` | Public | Canonical app base URL (e.g., `http://localhost:3000`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only** | Privileged server key for signed URLs, Storage cleanup, and `service_role` RPCs |
| `RESEND_API_KEY` | **Server-Only** | Optional Resend API key for transactional email alerts |
| `EMAIL_FROM` | Server Config | Sender address (`AuditTrail <onboarding@resend.dev>` in sandbox) |
| `EMAIL_DEMO_OVERRIDE_TO` | Server Config | Optional verified inbox override when using Resend sandbox testing |
| `OPEN_METEO_ARCHIVE_URL` | Server Config | Open-Meteo Historical Archive endpoint (`https://archive-api.open-meteo.com/v1/archive`) |
| `OPEN_METEO_FORECAST_URL` | Server Config | Open-Meteo Forecast endpoint (`https://api.open-meteo.com/v1/forecast`) |

### 3. Provision Supabase Schema, PostGIS & Private Storage

Apply the versioned SQL migrations in strict numeric order inside your Supabase SQL Editor or CLI (run the read-only inspection queries in [docs/DATABASE_VERIFICATION.md](docs/DATABASE_VERIFICATION.md) first; if legacy `schema.sql` tables or pre-existing `auth.users` exist, capture live ACLs before `STEP A` and run `STEP A` lines `29–321` as-is before `0001` and `STEP B` lines `338–385` as-is after `0001`–`0014` from `supabase/pre_migration_compat.sql`—both already include `BEGIN; ... COMMIT;`, while `0001`–`0014` should each be wrapped individually in `BEGIN; ... COMMIT;` inside SQL Editor, adding `SET LOCAL search_path = public, extensions;` inside `0001`'s wrapper if `extensions` is absent from session `search_path`):

1. `supabase/migrations/0001_core_schema_and_rls.sql`
2. `supabase/migrations/0002_rpc_locking_geofence_phash.sql`
3. `supabase/migrations/0003_site_helpers_and_views.sql`
4. `supabase/migrations/0004_worker_submission_rpc.sql`
5. `supabase/migrations/0005_duplicate_detection_race_safety.sql`
6. `supabase/migrations/0006_manager_review_locking_and_helpers.sql`
7. `supabase/migrations/0007_weather_penalties_notifications.sql`
8. `supabase/migrations/0008_client_portal_privacy_rpcs.sql`
9. `supabase/migrations/0009_revoke_legacy_client_evidence_rpc.sql`
10. `supabase/migrations/0010_harden_rls_helpers_and_policies.sql`
11. `supabase/migrations/0011_explicit_role_grants.sql`
12. `supabase/migrations/0012_harden_rls_helper_auth_checks.sql`
13. `supabase/migrations/0013_database_level_privacy_hardening.sql`
14. `supabase/migrations/0014_restrict_project_creation_to_managers_and_admins.sql`

> **Current Environment Status (2026-12-26):** Staging (`ipsqjdyceqdxirsxgsbj`) has `0001`–`0014` applied and verified with synthetic demo data. Production (`rtvsljzrxggxfayqngse`) has `0001`–`0013` + `STEP B` applied, **`0014` NOT yet applied**, and `https://audittrail-one.vercel.app` is still serving the legacy `cdfdfc3` deployment until a verified release merges to `main`. See [docs/DATABASE_VERIFICATION.md](docs/DATABASE_VERIFICATION.md).

Confirm that:
- The `postgis` extension is enabled.
- The `evidence` Storage bucket remains **private** (accessed strictly via short-lived 120-second server-signed URLs).

### 4. Load Synthetic Demo Data (Optional)

In Supabase Auth, create the three synthetic demo users:
- `manager.demo@audittrail.example`
- `worker.demo@audittrail.example`
- `client.demo@audittrail.example`

Then run `supabase/seed.sql` in the Supabase SQL Editor to seed the synthetic **SunGrid Commercial Rooftop 250kW (Demo)** (`SG-250-DEMO`) project, synthetic site coordinates (`150.00m` radius, `Asia/Karachi`), three milestones, worker assignments, and `penalty_enforcement_enabled = FALSE`.

### 5. Run & Verify Locally

```bash
npm.cmd run dev        # Start local Next.js dev server on http://localhost:3000
npm.cmd run typecheck  # tsc --noEmit
npm.cmd run lint       # eslint
npx.cmd vitest run     # 34 unit & SQL security-invariant test files (194 offline tests)
npm.cmd run build      # Production Next.js build (Turbopack)
```

*(Note: For offline CI builds without live Supabase credentials, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to non-secret placeholder values.)*

---

## Free-Tier Deployment & Maintenance Checklist

1. **Supabase Free Tier (7-Day Inactivity Pause):** Free-tier Supabase projects pause automatically after 7 days of inactivity. Check `GET /api/health` (`supabaseConfigured`, `serviceRoleConfigured`, `appUrlConfigured`, `resendConfigured`) or open the Supabase dashboard 24–48 hours before any live demo/evaluation.
2. **Vercel Hobby Tier:** Configure all server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`) strictly in Vercel Environment Variables (never `NEXT_PUBLIC_*`). Keep `sharp` running in Node.js server handlers (`next build` + Vercel serverless Node runtime).
3. **Open-Meteo Weather Data (CC BY 4.0):** AuditTrail displays attribution in the public footer and caches settled archive queries in `weather_records`. Archive data carries an ~5-day lag; unconfirmed days trigger explicit `manual_review` instead of assuming zero rain.
4. **Resend Sandbox Mode:** Without a verified custom sending domain, set `EMAIL_DEMO_OVERRIDE_TO` to your verified Resend test address; in-app notifications always persist in `notifications`.

---

## Documentation Index

- [Architecture, Routes, Schema & Business Rules](docs/SPEC_AND_ARCHITECTURE.md)
- [Database Verification & Migration Compatibility Runbook](docs/DATABASE_VERIFICATION.md)
- [Security Controls, Testing Matrix, Honest Limitations & Demo Script](docs/SECURITY_AND_TESTING.md)
- [Team Contribution Log (`Beenish`, `Rida`, `Hamiza`)](CONTRIBUTIONS.md)
