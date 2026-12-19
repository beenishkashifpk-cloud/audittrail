# AuditTrail — Security Posture, Testing Matrix & Demo Guide

## 1. Threat Model & Implemented Security Controls

| Threat / Vulnerability Class | Control Implemented in AuditTrail |
| :--- | :--- |
| **Unauthorized API / Unauthenticated Access** | All 23 protected `app/api/**/route.ts` handlers call `getAuthenticatedContext()` on the server (`/api/auth/signout` uses `createServerSupabaseClient`; `/api/health` is intentionally read-only public `GET`). |
| **Privilege Escalation via Public Signup** | Self-signup creates standard authenticated `profiles` records; project roles (`manager`, `worker`, `client`) are scoped via `project_members` and server-verified per `projectId`. |
| **Client Portal Writes / Horizontal IDOR** | All 3 `/api/client/*` endpoints export `GET` only; database RPCs (`0008`) filter strictly by authenticated client `project_members` membership and `review_status = 'approved'`, returning `404`/`403` on unauthorized `submissionId`s. |
| **Private Photo Exposure** | Photos live in the private `evidence` bucket; raw `storage_path` values are never rendered inside `"use client"` components. Authorized viewers receive short-lived `120s` server-generated signed URLs. |
| **Client GPS / Timestamp Spoofing** | PostGIS `compute_site_distance_meters` recalculates distance server-side from verified site coordinates; client-calculated distances or pass/fail booleans are never trusted. |
| **Duplicate Submission Race Conditions** | Server validates image magic bytes, extracts SHA-256 + `sharp` DCT pHash, runs `create_submission_atomic` with `pg_advisory_xact_lock`, and cleans up orphaned Storage uploads on rollback/rejection. |
| **Concurrent / Conflicting Manager Approvals** | `review_milestone_atomic` locks target rows with `SELECT ... FOR UPDATE`, honors `idempotency_keys`, enforces `allow_manager_self_approval`, returns `409` on conflicting concurrent decisions, and records append-only `milestone_status_history`. |
| **Silent Weather-Exemption Failures** | Open-Meteo outages, rate limits, or unconfirmed ~5-day archive lag explicitly resolve to `manual_review` instead of assuming `0 mm` rainfall. |
| **Browser Security Headers** | `next.config.ts` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`. |

---

## 2. Automated Verification Matrix (`tests/unit/`)

Run all local checks sequentially:

```powershell
npx.cmd next typegen
npm.cmd run typecheck
npm.cmd run lint
npx.cmd vitest run
$env:NEXT_TELEMETRY_DISABLED='1'
$env:NEXT_PUBLIC_SUPABASE_URL='https://ci-placeholder.supabase.co'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='ci-placeholder-anon-key'
npm.cmd run build
```

### Coverage Across 20 Vitest Files (`102` Tests)

- **Core Security & Cross-Role Matrix:** `chunk8-security-matrix.test.ts`, `chunk9-security-fixes.test.ts` (API auth gates, `GET`-only `/api/client/*`, zero secret/`storage_path`/admin leaks in `"use client"` code, RLS on all 16 tables across `0001`–`0009`, `REVOKE PUBLIC` / `GRANT service_role` on RPCs including Migration `0009` revocation of legacy `get_client_approved_evidence`, Manager self-demotion & self-removal guards), `sql-security-invariants.test.ts`
- **Foundation, Routing & Validation:** `api-response.test.ts`, `env.test.ts`, `routing.test.ts`, `schemas.test.ts`, `state-machine.test.ts`
- **Geofencing, Imaging & Duplicate Detection:** `geofence.test.ts`, `image-validation.test.ts`, `chunk2-verification-and-policies.test.ts`, `chunk3-submission-invariants.test.ts`, `phash-and-duplicates.test.ts`
- **Atomic Manager Reviews:** `chunk5-manager-reviews.test.ts`, `chunk5-locking-sql-invariants.test.ts`
- **Weather, Penalties & Notifications:** `chunk6-weather-and-penalties.test.ts`, `chunk6-sql-invariants.test.ts`, `chunk6-notifications-and-security.test.ts`
- **Client Portal & Public Landing Page:** `chunk7-client-portal.test.ts`, `chunk7-client-sql-invariants.test.ts`, `chunk7-landing-page.test.ts`

---

## 3. Verified Live Browser Checks & Remaining Live Supabase Checklist

1. **Live Browser Visual, Responsive & Unauthenticated Guard QA (`http://localhost:3000`, offline production build) — PASSED:**
   - **Landing Page (`/`):** Verified at Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) with zero horizontal overflow, zero console/page errors, working Hero role switcher (`Manager Review`, `Worker Capture`, `Client Portal`), and working mobile/tablet navigation drawer (`PublicHeader` switches to the responsive menu below `lg` / `1024px` to avoid tablet navbar crowding).
   - **Auth Pages (`/login`, `/signup`):** Verified clean rendering, zero console errors, and zero horizontal overflow at `1440×900` and `390×844` (without submitting credentials against placeholder CI Supabase URLs).
   - **Unauthenticated Route Guards:** Verified direct visits to `/manager`, `/worker`, and `/client` each redirect cleanly to `/login` without exposing role dashboards.
2. **Live Supabase Runtime End-to-End Test — Pending Live Credentials:** Unit and SQL-invariant suites run offline without live database credentials (`.env.local` not present in workspace). Before final demo presentation:
   - Run the read-only live schema check and take full schema + `public` + `auth` + Storage backups.
   - If pre-existing `schema.sql` tables or `auth.users` exist, reconcile safely using [supabase/pre_migration_compat.sql](file:///C:/Users/HCE/.gemini/antigravity/scratch/audittrail/supabase/pre_migration_compat.sql) (never dropping live data blindly), then apply migrations `0001` through `0009` in order.
   - Confirm `GET /api/health` returns `supabaseConfigured: true`, `serviceRoleConfigured: true`, and `appUrlConfigured: true` in production, optionally load `supabase/seed.sql`, and verify the 4-stage live workflow below:
     - [ ] Landing `/` + `/login` + `/signup` + unauthenticated `/manager` -> `/login` redirect
     - [ ] Manager creates project/site/milestone + invites Worker & Client (verify self-demotion blocked with `CANNOT_DEMOTE_SELF`)
     - [ ] Worker submits live camera photo + GPS -> verify PostGIS distance, SHA-256/pHash duplicate flag, and `Superseded` badge after resubmission
     - [ ] Manager approves/rejects in Evidence Inspector (120s signed URL + `review_milestone_atomic` lock) & checks `/manager/penalties`
     - [ ] Client logs into `/client` & `/client/evidence` -> verify approved-only progress, penalty notice only if enabled, and `403`/`404` on unapproved/other-project evidence IDs

---

## 4. End-to-End Demo Walkthrough (`SG-250-DEMO`)

1. **Public SaaS Landing Page (`/`):** Walk through the Hero interactive role switcher (`Manager Review`, `Worker Capture`, `Client Portal`), Problem/Solution flow, 5-step How It Works diagram, and Open-Meteo / private-storage trust guarantees.
2. **Manager Setup (`/login` -> `/manager`):** Sign in as `manager.demo@audittrail.example`. Open `SunGrid Commercial Rooftop 250kW (Demo)`, inspect `Sector B Solar Array Roof (Synthetic Demo)` (`150m` radius, `Asia/Karachi`), and verify milestones and `penalty_enforcement_enabled = FALSE`.
3. **Worker Evidence Capture (`/worker` -> `/worker/capture`):** Sign in as `worker.demo@audittrail.example`. Select `Mounting Rail Anchoring`, allow camera & GPS, capture an image, and submit. Inspect server verification output (`distance_meters`, geofence pass/fail, `SHA-256` & `pHash` checks). Submit a duplicate photo to demonstrate system duplicate flagging (`needs_review` / flagged).
4. **Manager Review & Row Locking (`/manager/reviews` -> `/manager/reviews/[submissionId]`):** Switch back to Manager, open the queued submission, view the 120s signed image, verify system verification vs. manager review distinction, test approving one submission and rejecting a flawed submission with a mandatory reason, and confirm append-only status history.
5. **Weather & Penalty Console (`/manager/penalties`) + Notifications:** Inspect the overdue synthetic milestone (`Inverter & Earthing Termination`), evaluate Open-Meteo weather telemetry and safe `manual_review` handling, and inspect notification alerts in the header bell.
6. **Strict Read-Only Client Portal (`/client` -> `/client/evidence` -> `/client/evidence/[submissionId]`):** Sign in as `client.demo@audittrail.example`. Confirm only `approved` evidence renders, completion percentages reflect only approved milestones, and pending/rejected submissions remain hidden.
