# AuditTrail — Specification & Architecture

## 1. System Architecture

AuditTrail is built on **Next.js 16.4.6** (`App Router`, `cacheComponents: true`, `partialPrefetching: true`) backed by **Supabase** (`Auth`, `PostgreSQL + PostGIS`, `Storage`).

- **Session & Request Edge (`proxy.ts`):** Refreshes Supabase SSR auth cookies safely across requests and delegates role authorization to server components, API handlers, and PostgreSQL RLS/RPCs.
- **Role-Based Separation:**
  - **Manager:** Creates projects, configures policies, manages GPS geofenced sites, creates milestones, assigns workers, reviews evidence with row locking, audits weather/penalties, and views/retries notifications.
  - **Worker:** Views assigned milestones and deadlines, captures live camera photo + geolocation evidence on site, inspects verification results (`pending`, `passed`, `failed`, `needs_review`), and tracks review history.
  - **Client:** Strictly read-only progress portal displaying authorized project completion percentages and **manager-approved** evidence only via privacy-scoped RPCs and short-lived server-signed URLs.
- **Verification vs. Approval Invariant:** System checks (`geofence`, `SHA-256` exact duplicates, `dct64-v1` pHash visual similarity) compute automated triage statuses without ever auto-approving a milestone. A human Manager retains final `approved` / `rejected` authority.

---

## 2. Application Routes & API Contracts

### App Router Pages (`app/`)

| Area | Routes |
| :--- | :--- |
| **Public & Auth** | `/`, `/login`, `/signup`, `/reset-password`, `/auth/callback`, custom `not-found` |
| **Shared** | `/welcome` (pending project access), `/settings` |
| **Manager** | `/manager`, `/manager/projects`, `/manager/projects/[projectId]`, `/manager/reviews`, `/manager/reviews/[submissionId]`, `/manager/penalties` |
| **Worker** | `/worker`, `/worker/capture`, `/worker/submissions` |
| **Client (Read-Only)** | `/client`, `/client/evidence`, `/client/evidence/[submissionId]` |

### Server API Route Namespaces (`app/api/**/route.ts`)

| Endpoint | Methods | Authorization | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Public | Placeholder-aware boolean readiness flags (`supabaseConfigured`, `serviceRoleConfigured`, `appUrlConfigured`, `resendConfigured`; zero secrets or user data) |
| `/api/auth/me` | `GET` | Authenticated | Caller identity + resolved memberships |
| `/api/auth/password` | `POST` | Authenticated self | Rate-limited password update & recovery completion (`updateUser`) |
| `/api/auth/signout` | `POST` | Authenticated session | Cookie/session termination |
| `/api/profile` | `PATCH` | Authenticated self | Update non-privileged profile fields only |
| `/api/projects`, `/api/projects/[projectId]` | `GET`, `POST` (`/projects`); `GET`, `PATCH` (`/[projectId]`) | Manager / Member scoped | Project creation, update & workspace inspection |
| `/api/projects/[projectId]/members` | `POST`, `DELETE` | Project Manager | Controlled role/membership assignment (blocks self-demotion and self-removal) |
| `/api/projects/[projectId]/policies` | `PATCH` | Project Manager | Configure geofence, duplicate, & penalty policy controls |
| `/api/projects/[projectId]/sites`, `/sites/[siteId]` | `POST` (`/sites`), `PATCH` (`/sites/[siteId]`) | Project Manager | PostGIS site coordinates, radius & IANA timezone |
| `/api/projects/[projectId]/milestones`, `/milestones/[milestoneId]`, `/assignments` | `POST` (`/milestones`), `PATCH` (`/[milestoneId]`), `POST`/`DELETE` (`/assignments`) | Project Manager | Milestones, due dates & worker assignments |
| `/api/worker/submissions` | `GET`, `POST` | Assigned Worker / Manager | Server-validated upload, PostGIS distance, SHA-256 + pHash duplicate check, atomic RPC |
| `/api/manager/reviews`, `/reviews/[submissionId]`, `/decision` | `GET`, `POST` | Project Manager | Review queue, signed 120s URL inspector, `FOR UPDATE` approve/reject + idempotency |
| `/api/manager/penalties`, `/penalties/[assessmentId]/override` | `GET`, `POST` | Project Manager | Weather-aware delay calculation & audited immutable override |
| `/api/manager/notifications/[notificationId]/retry` | `POST` | Project Manager | Retry failed email notification dispatch |
| `/api/client/overview`, `/evidence`, `/evidence/[submissionId]` | `GET` only | Assigned Client | Strict read-only approved progress & 120s signed evidence URLs |
| `/api/notifications`, `/notifications/[notificationId]/read` | `GET`, `PATCH` | Recipient user | In-app notification inbox & read receipts |

---

## 3. Database Schema & Privileged RPC Inventory (`supabase/migrations/0001`–`0014`)

Every SQL table has `ENABLE ROW LEVEL SECURITY` enforced across migrations `0001`–`0014` (see [docs/DATABASE_VERIFICATION.md](DATABASE_VERIFICATION.md) and `supabase/pre_migration_compat.sql` for non-destructive legacy schema reconciliation; `0010` hardens RLS helper grants, trigger `search_path`, self-demotion guard & notification update policy; `0011` revokes all default `Dxtm` (`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` via PG16/17-safe `REVOKE ALL`) privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role` on all 16 tables and `api_rate_limits_id_seq` before granting explicit least-privilege DML required when `postgres` lacks default `arwd` grants in `public`; `0012` adds `auth.uid()` / `service_role` anti-probing checks to all 4 `SECURITY DEFINER` RLS helpers and revokes `PUBLIC`/`anon`/`authenticated` `EXECUTE` on all 10 trigger functions; `0013` restricts direct base-table `SELECT` on `milestones`, `sites`, and `project_policies`, enforces `client_can_view_gps` inside `get_project_sites`, and adds column-scoped `get_client_project_milestones`, `get_client_project_policies`, and `get_worker_project_policy` RPCs; and `0014` restricts `create_project_with_owner` strictly to `profiles.account_role = 'admin'` or existing `project_members.role = 'manager'`, revoking `PUBLIC`/`anon` execution and granting `EXECUTE` to `authenticated` — **applied on Staging `ipsqjdyceqdxirsxgsbj`, NOT yet applied on Production `rtvsljzrxggxfayqngse`**):

- **Core Identity & Project Setup:** `profiles`, `projects`, `project_policies`, `project_members`, `sites`, `site_coordinate_history`, `milestones`, `milestone_assignments`
- **Evidence, Locking & Audit:** `submissions`, `milestone_status_history`, `idempotency_keys`, `api_rate_limits`
- **Weather, Penalties & Notifications:** `weather_records`, `penalty_assessments`, `penalty_assessment_history`, `notifications`

### `service_role`-Restricted PostgreSQL RPCs

All 10 privileged functions explicitly run `REVOKE ALL ON FUNCTION ... FROM PUBLIC` and `GRANT EXECUTE ... TO service_role` (and Migration `0009` explicitly revokes `PUBLIC`, `authenticated`, and `anon` execute access on the legacy `0002` `get_client_approved_evidence(UUID)` RPC):

1. `compute_site_distance_meters` (PostGIS geodesic distance against site coordinate)
2. `find_similar_phash_submissions` (64-bit Hamming distance visual similarity lookup)
3. `create_submission_atomic` (`pg_advisory_xact_lock` race-safe submission + duplicate + status transition)
4. `review_milestone_atomic` (`SELECT ... FOR UPDATE` row locking + `allow_manager_self_approval` check + append-only history)
5. `get_submission_coordinates` (Authorized coordinate lookup for inspector)
6. `get_site_weather_target` (Site coordinates + IANA timezone lookup for Open-Meteo adapter)
7. `upsert_penalty_assessment_atomic` (Idempotent penalty + weather exemption persistence)
8. `override_penalty_atomic` (Audited manager override writing immutable `penalty_assessment_history`)
9. `get_client_approved_evidence_records` (Client-membership + `approved`-only evidence filter)
10. `get_client_single_approved_evidence` (Single approved evidence check preventing IDOR & hiding raw worker/internal review fields)

---

## 4. Business Rules: Implemented Safe Defaults vs. Unconfirmed Policies

| Domain | Implemented Behavior & Safe Default | Configurable / Requires Team Confirmation |
| :--- | :--- | :--- |
| **Penalty Enforcement** | `penalty_enforcement_enabled = FALSE` by default (`0001` & `supabase/seed.sql`) | Daily rate vs. fixed fee, currency, maximum penalty cap, grace period, and resubmission clock rules are per-project settings confirmed before enabling binding charges |
| **Weather Exemption (Open-Meteo)** | Evaluates site IANA timezone local dates; daily `precipitation_sum >= 10mm` qualifies; ~5-day archive lag / API failures route to `manual_review` (never silently assumes zero rain) | Project teams may tune the `mm/day` threshold or switch variable semantics if contract terms differ |
| **Geofencing** | Server computes PostGIS geodesic distance (`ST_Distance`); client-submitted distances are ignored | Exact site radius (`radius_meters`, e.g., `150m` in seed) is configured per site by the Manager |
| **Duplicate & Similarity Detection** | Exact `SHA-256` hash collisions vs. `sharp` 64-bit DCT `dct64-v1` pHash visual similarity are kept strictly separate; pHash hits flag `needs_review` without labeling fraud | pHash Hamming threshold & cross-milestone scope are configurable in `project_policies` |
| **Client Visibility** | Clients only see projects they belong to and evidence with `review_status = 'approved'` | N/A (hard security invariant) |

---

## 5. Free-Tier Service Inventory

| Service | Tier | Free Limits & AuditTrail Safeguards |
| :--- | :--- | :--- |
| **Supabase** | Free | PostgreSQL + PostGIS + Auth + Private Storage; pauses after 7 days of inactivity (ping `/api/health` before demos) |
| **Vercel** | Hobby | Next.js 16 serverless runtime; security headers set in `next.config.ts`; server-only secrets isolated from `NEXT_PUBLIC_*` |
| **Open-Meteo** | Free Non-Commercial | Archive & Forecast REST APIs, no API key required, CC BY 4.0 footer attribution; settled archive data cached in `weather_records` |
| **Resend** | Free | Up to free-tier email quota; optional `EMAIL_DEMO_OVERRIDE_TO` sandbox guard; `notifications` table guarantees in-app delivery if email fails (`RESEND_API_KEY` & `EMAIL_FROM` currently unconfigured in Preview and Production — `resendConfigured: false`) |
