import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration6 = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0006_manager_review_locking_and_helpers.sql"
  ),
  "utf8"
);

const reviewsServer = fs.readFileSync(
  path.resolve(process.cwd(), "lib/server/reviews.ts"),
  "utf8"
);

const inspectorClient = fs.readFileSync(
  path.resolve(process.cwd(), "components/manager/evidence-inspector-client.tsx"),
  "utf8"
);

const queueClient = fs.readFileSync(
  path.resolve(process.cwd(), "components/manager/review-queue-client.tsx"),
  "utf8"
);

describe("Chunk 5: PostgreSQL Locking, Audit History Integrity & Security Invariants", () => {
  it("locks milestones, idempotency_keys, and submissions FOR UPDATE in deadlock-free order", () => {
    expect(migration6).toContain(
      "CREATE OR REPLACE FUNCTION public.review_milestone_atomic"
    );

    const milestoneLockPos = migration6.indexOf("FROM public.milestones");
    const idemLockPos = migration6.indexOf("FROM public.idempotency_keys");
    const subLockPos = migration6.indexOf("FROM public.submissions");

    expect(milestoneLockPos).toBeGreaterThan(-1);
    expect(idemLockPos).toBeGreaterThan(milestoneLockPos);
    expect(subLockPos).toBeGreaterThan(idemLockPos);

    expect(migration6).toMatch(/FROM public\.milestones[\s\S]*?FOR UPDATE;/);
    expect(migration6).toMatch(
      /FROM public\.idempotency_keys[\s\S]*?FOR UPDATE;/
    );
    expect(migration6).toMatch(/FROM public\.submissions[\s\S]*?FOR UPDATE;/);
  });

  it("blocks stale/superseded submissions, conflicting concurrent transitions, and unauthorized self-approval", () => {
    expect(migration6).toContain("v_old_status <> 'submitted'");
    expect(migration6).toContain("INVALID_STATE_TRANSITION");
    expect(migration6).toContain("v_submission.review_status <> 'pending_review'");
    expect(migration6).toContain("SUBMISSION_NOT_PENDING");
    expect(migration6).toContain("allow_manager_self_approval");
    expect(migration6).toContain("SELF_APPROVAL_FORBIDDEN");
    expect(migration6).toContain("REJECTION_REASON_REQUIRED");
    expect(migration6).toContain("IDEMPOTENCY_CONFLICT");
  });

  it("revokes PUBLIC execute and restricts privileged review/coordinate RPCs strictly to service_role", () => {
    expect(migration6).toContain(
      "REVOKE ALL ON FUNCTION public.review_milestone_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;"
    );
    expect(migration6).toContain(
      "GRANT EXECUTE ON FUNCTION public.review_milestone_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;"
    );
    expect(migration6).toContain(
      "REVOKE ALL ON FUNCTION public.get_submission_coordinates(UUID) FROM PUBLIC;"
    );
    expect(migration6).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_submission_coordinates(UUID) TO service_role;"
    );
  });

  it("protects milestone_status_history as append-only with a BEFORE UPDATE OR DELETE trigger", () => {
    expect(migration6).toContain("prevent_milestone_history_mutation");
    expect(migration6).toContain(
      "BEFORE UPDATE OR DELETE ON public.milestone_status_history"
    );
    expect(migration6).toContain("INSERT INTO public.milestone_status_history");
  });

  it("extracts PostGIS coordinates via ST_Y (latitude) and ST_X (longitude)", () => {
    expect(migration6).toContain(
      "ST_Y(s.captured_location::geometry)"
    );
    expect(migration6).toContain(
      "ST_X(s.captured_location::geometry)"
    );
    expect(migration6).toContain("ST_Y(st.location::geometry)");
    expect(migration6).toContain("ST_X(st.location::geometry)");
  });

  it("never exposes service-role admin client or raw storage paths to browser client components", () => {
    expect(reviewsServer).toContain('import "server-only"');
    expect(reviewsServer).toContain("SIGNED_EVIDENCE_URL_TTL_SECONDS = 120");
    expect(reviewsServer).toContain("verifyProjectRole");

    expect(inspectorClient).not.toContain("createAdminSupabaseClient");
    expect(inspectorClient).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(inspectorClient).not.toContain("storage_path");

    expect(queueClient).not.toContain("createAdminSupabaseClient");
    expect(queueClient).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(queueClient).not.toContain("storage_path");
  });
});
