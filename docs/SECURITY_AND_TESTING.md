# AuditTrail — Security Posture, Testing Matrix & Demo Guide

## 1. Threat Model & Implemented Security Controls

| Threat / Vulnerability Class | Control Implemented in AuditTrail |
| :--- | :--- |
| **Unauthorized API / Unauthenticated Access** | All `25` protected `app/api/**/route.ts` handlers check authentication on the server (`getAuthenticatedContext()`, or `createServerSupabaseClient()` in `/api/auth/signout`); `/api/health` is intentionally read-only public `GET`. (`app/auth/callback/route.ts` handles OTP/code exchange and safe redirects.) |
| **Privilege Escalation via Public Signup** | Self-signup creates standard authenticated `profiles` records with `account_role = 'member'` and zero project memberships, routing new users to `/welcome` (Pending Project Access). Project roles (`manager`, `worker`, `client`) are scoped via `project_members` and server-verified per `projectId`. Migration `0014` enforces Manager/Admin-only project creation inside `create_project_with_owner` (applied on Staging; pending on Production). |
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

### Coverage Across 34 Vitest Files (`194` Offline Tests)

- **Core Security & Cross-Role Matrix:** `chunk8-security-matrix.test.ts`, `chunk9-security-fixes.test.ts`, `sql-compat-invariants.test.ts`, `sql-security-invariants.test.ts`, `sql-hardening-0010.test.ts`, `sql-grants-0011.test.ts`, `sql-helper-hardening-0012.test.ts`, `security-adversarial-0012.test.ts`, `sql-privacy-hardening-0013.test.ts`, `role-provisioning-option-a.test.ts` (API auth gates, `GET`-only `/api/client/*`, zero secret/`storage_path`/admin leaks in `"use client"` code, RLS on all 16 tables across `0001`–`0014`, append-only history table immutability triggers & notification update guards, `REVOKE PUBLIC` / `GRANT service_role` on RPCs including chronological `0009` revocation of legacy `get_client_approved_evidence`, `0010` revocation of `PUBLIC`/`anon` on `0001` RLS helpers, fixed `search_path = public` on 8 trigger functions, DB-level manager self-demotion guard & `notifications` member-scoped update policy, `0011` revokes all default `Dxtm` (`TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN` via PG16/17-safe `REVOKE ALL`) privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role` on all 16 tables and `api_rate_limits_id_seq` before granting explicit least-privilege DML + sequence `USAGE`/`SELECT` to `service_role` and least-privilege DML to `authenticated`, `0012` anti-probing `auth.uid()`/`service_role` checks on all 4 `SECURITY DEFINER` RLS helpers + trigger `EXECUTE` revocation across all 10 trigger functions, `0013` base-table RLS tightening on `milestones`/`sites`/`project_policies` + SQL-level `get_project_sites` GPS/notes masking + physically column-scoped `get_client_project_milestones`/`get_client_project_policies`/`get_worker_project_policy` RPCs + mixed-role API caller routing tests, `0014` strict Option A project-creation authorization inside `create_project_with_owner` with `REVOKE ALL ... FROM PUBLIC, anon` and `GRANT EXECUTE ... TO authenticated`, zero `storage.objects` client policies, non-destructive `pre_migration_compat.sql` static invariants, and API-layer Manager self-demotion & self-removal guards)
- **Foundation, Auth, Routing & Validation:** `api-response.test.ts`, `auth-portal-and-feedback.test.ts`, `env.test.ts`, `not-found-page.test.ts`, `password-recovery-and-cleanup.test.ts` (incl. Supabase Auth error sanitization on `POST /api/auth/password`), `release-polish-regressions.test.ts`, `routing.test.ts`, `schemas.test.ts`, `state-machine.test.ts`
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
3. **Database, Staging Preview & Production Release Gate Status (Updated 2026-12-26):**
   - **Completed (Verified):**
     - Offline CI suite (`typecheck`, `lint`, `34` Vitest files / `194` offline tests, production `next build`).
     - H1 read-only inspection (`rtvsljzrxggxfayqngse` confirmed as Case 2 legacy schema) and H2 selective Tier-1 backup verification on `E:\AuditTrail-Backups\h2_20261222_192641_0335b9d1` (`E:\` was initially inaccessible on 2026-12-26, then manually unlocked and verified read-only: **`19/19` files readable, `18/18` SHA-256 checksums passing**, `17/17` manifest sizes/hashes matching).
     - Isolated PG `17.12` + PostGIS `3.7.0` scratch verification (`audittrail_scratch_0013`, 2026-12-25) covering read-only backup restore, live-mirrored `pg_default_acl`, `STEP A`, `CP1`, `0001`–`0013` individually (`0001` requires `SET LOCAL search_path = public, extensions;` when `extensions` is absent from `search_path`), `STEP B`, `CP2A`–`2F` (`33/33` functions, `0` violations incl. PG17 `MAINTAIN`), `12/12` SQL role tests (`anon`/`client`/`worker`/`manager`/`service_role`), and `0013` Part E rollback + re-apply.
     - **Production DB (`rtvsljzrxggxfayqngse`):** `0001`–`0013` + `STEP B` applied and post-migration checkpoints `2A`–`2F` passed (**`0014` NOT yet applied on Production**).
     - **Staging DB (`ipsqjdyceqdxirsxgsbj`) & Vercel Preview (`b/docs-and-demo-prep`):** `0001`–`0014` applied and verified, synthetic demo accounts/data seeded (`16/16` RLS tables, private `evidence` bucket), Preview `GET /api/health` returns HTTP `200` (`supabaseConfigured: true`, `serviceRoleConfigured: true`, `appUrlConfigured: true`, `resendConfigured: false`). Authenticated Staging Preview visual/read-only QA completed across Home/Auth, Manager (`304364b`; 4 follow-up layout fixes shipped in `1827ee2`), Worker (`05f9897`), and Client (`7aec3f4`).
   - **Still Pending / Known Limitations (`NOT` Executed or `BLOCKED`):**
     - **Production migration `0014`:** Not yet applied to `rtvsljzrxggxfayqngse` (read-only pre-check confirmed legacy `0002` function body and `0` `admin` / `0` `project_members`; bootstrap initial owner `admin` alongside `0014`).
     - **Production app deployment:** `https://audittrail-one.vercel.app` is still serving legacy `cdfdfc3` (PR #1; `/api/health` returns HTTP `404` HTML) until `b/docs-and-demo-prep` is merged to `main`.
     - **Email / SMTP / Resend:** `RESEND_API_KEY` and `EMAIL_FROM` are absent from both Preview and Production (`resendConfigured: false`; in-app notifications fall back to `skipped_demo`). Supabase Auth custom SMTP had placeholder credentials earlier and remains unverified — signup confirmation and password-reset email delivery are **BLOCKED** until configured and tested.
     - **USB backup access:** `E:\AuditTrail-Backups\h2_20261222_192641_0335b9d1` was initially inaccessible on 2026-12-26, then manually unlocked and verified (`19/19` files readable, `18/18` SHA-256 checksums passing); keep read-only through rollout.
     - **Untested live checks:** PostgREST HTTP JWT tests post-`0014` on Production, unassigned `/welcome` live login on Staging, physical HTTPS mobile `getUserMedia` camera capture/upload on latest commit, post-fix screenshots for Manager `1827ee2`, multi-project Client switcher & `client_can_view_gps = true` view, and replacing the synthetic black `1280×720` demo JPEG on Staging if presenting real solar imagery. Open-Meteo archive lag (~5 days) resolves unconfirmed days to `manual_review`.
     - Follow [docs/DATABASE_VERIFICATION.md](DATABASE_VERIFICATION.md) before applying `0014` to Production:
       - [x] Landing `/` + `/login` + `/signup` + unauthenticated protected route redirects + custom 404
       - [x] Authenticated Staging Preview read-only QA: Manager (`304364b`), Worker (`05f9897`), Client (`7aec3f4`)
       - [ ] Production migration `0014` + PostgREST HTTP JWT verification on `rtvsljzrxggxfayqngse`
       - [ ] Live unassigned `/welcome` login & SMTP signup/password-reset email round-trip
       - [ ] Physical HTTPS mobile camera/GPS capture & upload on latest release commit
       - [ ] Merge `b/docs-and-demo-prep` → `main` & verify Production `/api/health` + 3-role smoke check

---

## 4. End-to-End Demo Walkthrough (`SG-250-DEMO`)

1. **Public SaaS Landing Page (`/`):** Walk through the Hero interactive role switcher (`Manager Review`, `Worker Capture`, `Client Portal`), Problem/Solution flow, 5-step How It Works diagram, and Open-Meteo / private-storage trust guarantees.
2. **Manager Setup (`/login` -> `/manager`):** Sign in as `manager.demo@audittrail.example`. Open `SunGrid Commercial Rooftop 250kW (Demo)`, inspect `Sector B Solar Array Roof (Synthetic Demo)` (`150m` radius, `Asia/Karachi`), and verify milestones and `penalty_enforcement_enabled = FALSE`.
3. **Worker Evidence Capture (`/worker` -> `/worker/capture`):** Sign in as `worker.demo@audittrail.example`. Select `Mounting Rail Anchoring`, allow camera & GPS, capture an image, and submit. Inspect server verification output (`distance_meters`, geofence pass/fail, `SHA-256` & `pHash` checks). Submit a duplicate photo to demonstrate system duplicate flagging (`needs_review` / flagged).
4. **Manager Review & Row Locking (`/manager/reviews` -> `/manager/reviews/[submissionId]`):** Switch back to Manager, open the queued submission, view the 120s signed image, verify system verification vs. manager review distinction, test approving one submission and rejecting a flawed submission with a mandatory reason, and confirm append-only status history.
5. **Weather & Penalty Console (`/manager/penalties`) + Notifications:** Inspect the overdue synthetic milestone (`Inverter & Earthing Termination`), evaluate Open-Meteo weather telemetry and safe `manual_review` handling, and inspect notification alerts in the header bell.
6. **Strict Read-Only Client Portal (`/client` -> `/client/evidence` -> `/client/evidence/[submissionId]`):** Sign in as `client.demo@audittrail.example`. Confirm only `approved` evidence renders, completion percentages reflect only approved milestones, and pending/rejected submissions remain hidden.
