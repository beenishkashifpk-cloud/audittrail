import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import {
  DELETE as deleteMemberRoute,
  POST as postMemberRoute,
} from "@/app/api/projects/[projectId]/members/route";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const MANAGER_1 = "77777777-7777-4777-8777-777777777777";
const WORKER_1 = "99999999-9999-4999-8999-999999999999";

describe("Chunk 9 Security Fixes & Worker Superseded Status Display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 29,
      limit: 30,
      windowSeconds: 600,
    });
  });

  it("revokes PUBLIC, authenticated, and anon execute access to legacy get_client_approved_evidence in migration 0009", () => {
    const migration9 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0009_revoke_legacy_client_evidence_rpc.sql"
      ),
      "utf8"
    );

    expect(migration9).toContain(
      "REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM PUBLIC;"
    );
    expect(migration9).toContain(
      "REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM authenticated;"
    );
    expect(migration9).toContain(
      "REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM anon;"
    );
  });

  it("blocks project managers from demoting themselves via POST /api/projects/[projectId]/members", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: MANAGER_1,
      email: "manager@audittrail.example",
      profile: { id: MANAGER_1, email: "manager@audittrail.example" },
    });
    mockVerifyProjectRole.mockResolvedValue("manager");

    const upsertSpy = vi.fn();
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        ilike: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(async () => ({
          data: {
            id: MANAGER_1,
            full_name: "Demo Manager",
            email: "manager@audittrail.example",
          },
          error: null,
        })),
      })),
    });
    mockCreateServerSupabaseClient.mockResolvedValue({
      from: vi.fn(() => ({ upsert: upsertSpy })),
    });

    const req = new Request(
      `http://localhost:3000/api/projects/${PROJECT_A}/members`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "manager@audittrail.example",
          role: "worker",
        }),
      }
    );

    const res = await postMemberRoute(req, {
      params: Promise.resolve({ projectId: PROJECT_A }),
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.ok).toBe(false);
    expect(json.code).toBe("CANNOT_DEMOTE_SELF");
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it("enforces manager authorization on POST and blocks self-removal on DELETE", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: WORKER_1,
      email: "worker@audittrail.example",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValue(null);

    const forbiddenRes = await postMemberRoute(
      new Request(`http://localhost:3000/api/projects/${PROJECT_A}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "other@audittrail.example",
          role: "client",
        }),
      }),
      { params: Promise.resolve({ projectId: PROJECT_A }) }
    );
    expect(forbiddenRes.status).toBe(403);

    const deleteSelfRes = await deleteMemberRoute(
      new Request(
        `http://localhost:3000/api/projects/${PROJECT_A}/members?userId=${WORKER_1}`,
        { method: "DELETE" }
      ),
      { params: Promise.resolve({ projectId: PROJECT_A }) }
    );
    const deleteJson = await deleteSelfRes.json();
    expect(deleteSelfRes.status).toBe(400);
    expect(deleteJson.ok).toBe(false);
    expect(deleteJson.code).toBe("CANNOT_REMOVE_SELF");
  });

  it("renders SubmissionReviewStatusPill in Worker history views instead of collapsing superseded attempts", () => {
    const workerDash = fs.readFileSync(
      path.resolve(process.cwd(), "app/worker/page.tsx"),
      "utf8"
    );
    const workerHistoryPage = fs.readFileSync(
      path.resolve(process.cwd(), "app/worker/submissions/page.tsx"),
      "utf8"
    );
    const workerDashClient = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/worker/worker-dashboard-client.tsx"
      ),
      "utf8"
    );

    expect(workerDash).toContain("SubmissionReviewStatus");
    expect(workerHistoryPage).toContain("SubmissionReviewStatusPill");
    expect(workerDashClient).toContain("SubmissionReviewStatusPill");
  });
});
