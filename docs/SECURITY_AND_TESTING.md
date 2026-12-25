# AuditTrail — Security Posture, Testing Matrix & Demo Guide

## 1. Threat Model & Implemented Security Controls

| Threat / Vulnerability Class | Control Implemented in AuditTrail |
| :--- | :--- |
| **Unauthorized API / Unauthenticated Access** | All 24 protected `app/api/**/route.ts` handlers call `getAuthenticatedContext()` on the server (`/api/auth/signout` uses `createServerSupabaseClient`; `/api/health` is intentionally read-only public `GET`). |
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

### Coverage Across 30 Vitest Files (`163` Offline Tests)

- **Core Security & Cross-Role Matrix:** `chunk8-security-matrix.test.ts`, `chunk9-security-fixes.test.ts`, `sql-compat-invariants.test.ts`, `sql-security-invariants.test.ts`, `sql-hardening-0010.test.ts`, `sql-grants-0011.test.ts`, `sql-helper-hardening-0012.test.ts`, `security-adversarial-0012.test.ts`, `sql-privacy-hardening-0013.test.ts` (API auth gates, `GET`-only `/api/client/*`, zero secret/`storage_path`/admin leaks in `"use client"` code, RLS on all 16 tables across `0001`–`0013`, append-only history table immutability triggers & notification update guards, `REVOKE PUBLIC` / `GRANT service_role` on RPCs including chronological `0009` revocation of legacy `get_client_approved_evidence`, `0010` revocation of `PUBLIC`/`anon` on `0001` RLS helpers, fixed `search_path = public` on 8 trigger functions, DB-level manager self-demotion guard & `notifications` member-scoped update policy, `0011` revokes all default `Dxtm` (`TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN` via PG16/17-safe `REVOKE ALL`) privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role` on all 16 tables and `api_rate_limits_id_seq` before granting explicit least-privilege DML + sequence `USAGE`/`SELECT` to `service_role` and least-privilege DML to `authenticated`, `0012` anti-probing `auth.uid()`/`service_role` checks on all 4 `SECURITY DEFINER` RLS helpers + trigger `EXECUTE` revocation across all 10 trigger functions, `0013` base-table RLS tightening on `milestones`/`sites`/`project_policies` + SQL-level `get_project_sites` GPS/notes masking + physically column-scoped `get_client_project_milestones`/`get_client_project_policies`/`get_worker_project_policy` RPCs + mixed-role API caller routing tests, zero `storage.objects` client policies, non-destructive `pre_migration_compat.sql` static invariants, and API-layer Manager self-demotion & self-removal guards)
- **Foundation, Auth, Routing & Validation:** `api-response.test.ts`, `env.test.ts`, `password-recovery-and-cleanup.test.ts` (incl. Supabase Auth error sanitization on `POST /api/auth/password`), `routing.test.ts`, `schemas.test.ts`, `state-machine.test.ts`
- **Plain-Language UI, Frontend Error States & API Error Sanitization:** `ui-plain-language.test.ts`, `frontend-ui-states.test.ts` (keeps user-facing UI free of internal DB/crypto/PostgREST jargon, enforces human-readable missing penalty labels and status pills, verifies `sanitizeDatabaseError` / `apiSafeDatabaseError` adoption across API routes and RPC callers including `app/api/worker/submissions/route.ts` and `lib/server/penalties.ts`, and checks safe JSON parsing, modal/refresh error states, broken-image fallbacks, `Escape` dismissal, `aria-label` coverage, and mobile `min-w-0`/`flex-wrap` wrapping across Client, Manager, Worker, and `NotificationBell` components)
- **Geofencing, Imaging & Duplicate Detection:** `geofence.test.ts`, `image-validation.test.ts`, `chunk2-verification-and-policies.test.ts`, `chunk3-submission-invariants.test.ts`, `phash-and-duplicates.test.ts`
- **Atomic Manager Reviews:** `chunk5-manager-reviews.test.ts`, `chunk5-locking-sql-invariants.test.ts`
- **Weather, Penalties & Notifications:** `chunk6-weather-and-penalties.test.ts`, `chunk6-sql-invariants.test.ts`, `chunk6-notifications-and-security.test.ts`
- **Client Portal & Public Landing Page:** `chunk7-client-portal.test.ts`, `chunk7-client-sql-invariants.test.ts`, `chunk7-landing-page.test.ts`

---

## 3. Verified Live Browser Checks & Remaining Live Supabase Checklist

1. **Browser Visual, Responsive, Accessibility & Permission Guard QA (`http://localhost:3005`, offline production build under `ci-placeholder` Supabase keys) — PASSED (`r/responsive-qa-demo`):**
   - **Landing Page (`/`):** Verified at Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) with `0px` horizontal overflow (`boundingBox().width` matching viewport client width), `0` console/page errors, working Hero role switcher tabs (`Manager Review`, `Worker Capture`, `Client Portal` updating `aria-selected` and preview copy), accessible `<lg` drawer open/close at `768px` & `390px`, and sequential `Tab` focus rings.
   - **Auth Pages (`/login`, `/signup`):** Verified at `1440×900` and `390×844` with `0px` horizontal overflow and `0` console/page errors. Fixed mobile `<lg` ordering so the Auth form stays above the initial `844px` fold, prevented two-line wrapping on `"Create Account"` at `390px`, verified password show/hide toggle (`type="password"` <-> `"text"`), and moved Zod validation (`"Enter a valid email address."`) ahead of missing-env warnings on invalid form input.
   - **Unauthenticated Route Guards (Direct Navigation Check):** Directly tested all 10 protected routes (`/manager`, `/manager/projects`, `/manager/reviews`, `/manager/penalties`, `/worker`, `/worker/capture`, `/worker/submissions`, `/client`, `/client/evidence`, `/settings`) at `1440×900`; every route redirected cleanly to `/login` (`HTTP 200`, `0` exposed role UI, `0` console/page errors). `/api/health` returned `{ ok: true, supabaseConfigured: false, ... }` safely under placeholder keys.
   - **Genuine Captured Screenshots:** Stored under `docs/qa-screenshots/` (`landing-desktop-1440.png`, `landing-tablet-drawer-768.png`, `landing-mobile-390.png`, `login-desktop-1440.png`, `login-mobile-390.png`, `signup-mobile-390.png`).
2. **Post-Phase-1 Browser Re-Verification (`r/frontend-completion`, offline production build under `ci-placeholder` keys) — PASSED:**
   - Re-tested `/` at desktop (container rendered `1265px` effective width after scrollbar, requested `1440×900`), tablet (`768×1024` / `753px` effective width with drawer toggle), and mobile (`390×844` / `375px` effective width), plus `/login` & `/signup` at `390×844` and unauthenticated redirects on `/worker`, `/manager`, and `/client` -> `/login`. Confirmed `"Proof of work you can actually audit."`, plain-language Hero tab previews (`Manager Review`, `Worker Capture`, `Client Portal` updating `aria-selected`), password visibility toggle, `0` horizontal scroll shift across tested viewports, and `0` console/page errors. *(Follow-up resolved locally: Hero preview container now declares `role="tabpanel"`, `aria-controls="preview-tabpanel"`, and `aria-labelledby`.)*
   - **Genuine Post-Phase-1 Screenshots:** `docs/qa-screenshots/post-phase1-landing-desktop.png`, `post-phase1-landing-tablet-drawer-768.png`, `post-phase1-landing-mobile-390.png`, `post-phase1-login-mobile-390.png`, `post-phase1-login-redirect-desktop.png`.
   - **Scope Boundary:** Authenticated dashboards (`/worker`, `/manager`, `/client`, `/settings`), live camera/GPS, and signed-URL image flows were **NOT** tested offline.
3. **Database Gate Progress & Pending Authenticated Live E2E Test:**
   - **Completed (Verified):** Offline CI checks (`typecheck`, `lint`, `30` Vitest files / `163` tests, offline production `next build` `32/32` pages), H1 read-only inspection (`rtvsljzrxggxfayqngse` confirmed as Case 2 legacy schema), H2 selective Tier-1 backup verification on encrypted USB `E:\AuditTrail-Backups\h2_20261222_192641_0335b9d1` (`19/19` files, `18/18` SHA-256 checksums re-verified 2026-12-24 & 2026-12-25), live read-only **Checkpoints `0A`, `0B`, and `0C` / Query 5** (**PostgreSQL `17.12`**, `postgis 3.3.7` & `pgcrypto 1.3` in `extensions`, `0` `storage.objects` policies, caught missing `postgres` default `arwd` DML grants addressed locally in `0011`), and **isolated PG `17.12` + PostGIS `3.7.0` scratch verification (`audittrail_scratch_0013`, 2026-12-25)** covering read-only backup restore, live-mirrored `pg_default_acl`, `STEP A`, `CP1`, `0001`–`0013` individually (`0001` requires `SET LOCAL search_path = public, extensions;` when `extensions` is absent from `search_path`), `STEP B`, `CP2A`–`2F` (`33/33` functions, `0` violations incl. PG17 `MAINTAIN`), `12/12` SQL role tests (`anon`/`client`/`worker`/`manager`/`service_role`), and `0013` Part E rollback + re-apply.
   - **Still Pending (`NOT` Executed / `BLOCKED`):** Live `STEP A`, migrations `0001`–`0013`, `STEP B`, HTTP PostgREST JWT integration tests (distinct from SQL `SET LOCAL ROLE` tests), Vercel/local missing env vars (`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`), merging `b/docs-and-demo-prep` to `main` (`audittrail-one.vercel.app` currently serves legacy `cdfdfc3`), creating planned synthetic demo accounts, and authenticated live end-to-end screens/camera/GPS testing:
   - Follow [docs/DATABASE_VERIFICATION.md](DATABASE_VERIFICATION.md) (reconciling Case 2 legacy tables via `supabase/pre_migration_compat.sql` after capturing Checkpoints `0A`/`0B`).
   - Confirm `GET /api/health` returns `supabaseConfigured: true`, `serviceRoleConfigured: true`, and `appUrlConfigured: true` in production, optionally load `supabase/seed.sql`, and verify the remaining live authenticated workflows below:
     - [x] Landing `/` + `/login` + `/signup` + unauthenticated `/manager`, `/worker`, `/worker/capture`, `/client`, `/settings` -> `/login` redirect
     - [ ] Authenticated `/manager`: creates project/site/milestone + invites Worker & Client (verify self-demotion blocked with `CANNOT_DEMOTE_SELF`)
     - [ ] Authenticated `/worker/capture`: live camera + GPS permission grant/denial + geofence distance, SHA-256/pHash duplicate flag, and `Superseded` badge after resubmission
     - [ ] Authenticated `/manager/reviews` & `/manager/penalties`: approves/rejects in Evidence Inspector (120s signed URL + `review_milestone_atomic` lock) & checks weather/penalty evaluation
     - [ ] Authenticated `/client` & `/client/evidence`: approved-only progress, penalty notice only if enabled, and `403`/`404` on unapproved/other-project evidence IDs

---

## 4. End-to-End Demo Walkthrough (`SG-250-DEMO`)

1. **Public SaaS Landing Page (`/`):** Walk through the Hero interactive role switcher (`Manager Review`, `Worker Capture`, `Client Portal`), Problem/Solution flow, 5-step How It Works diagram, and Open-Meteo / private-storage trust guarantees.
2. **Manager Setup (`/login` -> `/manager`):** Sign in as `manager.demo@audittrail.example`. Open `SunGrid Commercial Rooftop 250kW (Demo)`, inspect `Sector B Solar Array Roof (Synthetic Demo)` (`150m` radius, `Asia/Karachi`), and verify milestones and `penalty_enforcement_enabled = FALSE`.
3. **Worker Evidence Capture (`/worker` -> `/worker/capture`):** Sign in as `worker.demo@audittrail.example`. Select `Mounting Rail Anchoring`, allow camera & GPS, capture an image, and submit. Inspect server verification output (`distance_meters`, geofence pass/fail, `SHA-256` & `pHash` checks). Submit a duplicate photo to demonstrate system duplicate flagging (`needs_review` / flagged).
4. **Manager Review & Row Locking (`/manager/reviews` -> `/manager/reviews/[submissionId]`):** Switch back to Manager, open the queued submission, view the 120s signed image, verify system verification vs. manager review distinction, test approving one submission and rejecting a flawed submission with a mandatory reason, and confirm append-only status history.
5. **Weather & Penalty Console (`/manager/penalties`) + Notifications:** Inspect the overdue synthetic milestone (`Inverter & Earthing Termination`), evaluate Open-Meteo weather telemetry and safe `manual_review` handling, and inspect notification alerts in the header bell.
6. **Strict Read-Only Client Portal (`/client` -> `/client/evidence` -> `/client/evidence/[submissionId]`):** Sign in as `client.demo@audittrail.example`. Confirm only `approved` evidence renders, completion percentages reflect only approved milestones, and pending/rejected submissions remain hidden.
