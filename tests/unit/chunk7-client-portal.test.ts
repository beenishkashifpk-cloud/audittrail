import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

import {
  calculateClientProjectProgress,
  toClientMilestoneStatus,
} from "@/lib/domain/client-portal";
import {
  CLIENT_SIGNED_URL_TTL_SECONDS,
  getClientApprovedEvidenceDetail,
  getClientPortalOverview,
} from "@/lib/server/client-portal";
import * as overviewRoute from "@/app/api/client/overview/route";
import * as evidenceRoute from "@/app/api/client/evidence/route";
import * as detailRoute from "@/app/api/client/evidence/[submissionId]/route";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const SITE_A = "33333333-3333-4333-8333-333333333333";
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441";
const MILESTONE_2 = "44444444-4444-4444-8444-444444444442";
const MILESTONE_3 = "44444444-4444-4444-8444-444444444443";
const APPROVED_SUB_1 = "55555555-5555-4555-8555-555555555551";
const PENDING_SUB_2 = "55555555-5555-4555-8555-555555555552";
const REJECTED_SUB_3 = "55555555-5555-4555-8555-555555555553";
const CLIENT_USER = "66666666-6666-4666-8666-666666666666";
const WORKER_USER = "77777777-7777-4777-8777-777777777777";

function makeQueryBuilder(result: { data: unknown; error?: unknown }) {
  const payload = { data: result.data, error: result.error ?? null };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order", "limit"]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.maybeSingle = vi.fn(async () => payload);
  builder.single = vi.fn(async () => payload);
  builder.then = (
    onFulfilled: (v: unknown) => unknown,
    onRejected?: (e: unknown) => unknown
  ) => Promise.resolve(payload).then(onFulfilled, onRejected);
  return builder;
}

describe("Chunk 7 (Rida): Client Progress Calculations & Read-Only Contract", () => {
  it("counts ONLY approved milestones toward progress and excludes pending, submitted, and rejected", () => {
    const progress = calculateClientProjectProgress([
      "approved",
      "pending",
      "submitted",
      "rejected",
      "approved",
    ]);

    expect(progress).toEqual({
      totalMilestones: 5,
      completedMilestones: 2,
      pendingMilestones: 3,
      progressPercent: 40,
    });

    expect(calculateClientProjectProgress([])).toEqual({
      totalMilestones: 0,
      completedMilestones: 0,
      pendingMilestones: 0,
      progressPercent: 0,
    });

    // Rejected and submitted states collapse cleanly to non-approved `"pending"` for clients
    expect(toClientMilestoneStatus("approved")).toBe("approved");
    expect(toClientMilestoneStatus("submitted")).toBe("pending");
    expect(toClientMilestoneStatus("rejected")).toBe("pending");
    expect(toClientMilestoneStatus("pending")).toBe("pending");
  });

  it("exposes strictly read-only GET handlers on all /api/client/* endpoints (no POST/PATCH/PUT/DELETE)", () => {
    for (const routeMod of [overviewRoute, evidenceRoute, detailRoute]) {
      const mod = routeMod as Record<string, unknown>;
      expect(typeof mod.GET).toBe("function");
      expect(mod.POST).toBeUndefined();
      expect(mod.PATCH).toBeUndefined();
      expect(mod.PUT).toBeUndefined();
      expect(mod.DELETE).toBeUndefined();
    }
  });
});

describe("Chunk 7 (Rida): Client Authorization, IDOR, Approved-Only Gallery & Signed URL Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests across all client API routes with HTTP 401", async () => {
    mockGetAuthenticatedContext.mockResolvedValue(null);

    expect(
      (
        await overviewRoute.GET(
          new Request("https://audittrail.test/api/client/overview")
        )
      ).status
    ).toBe(401);

    expect(
      (
        await evidenceRoute.GET(
          new Request("https://audittrail.test/api/client/evidence")
        )
      ).status
    ).toBe(401);

    expect(
      (
        await detailRoute.GET(
          new Request(
            `https://audittrail.test/api/client/evidence/${APPROVED_SUB_1}`
          ),
          { params: Promise.resolve({ submissionId: APPROVED_SUB_1 }) }
        )
      ).status
    ).toBe(401);
  });

  it("blocks worker-only users and cross-project IDOR client queries with HTTP 403", async () => {
    // Worker-only user attempting to view /api/client/overview => 403
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    const workerRes = await getClientPortalOverview(WORKER_USER);
    expect(workerRes.ok).toBe(false);
    if (!workerRes.ok) {
      expect(workerRes.status).toBe(403);
    }

    // Client authorized on PROJECT_A requesting PROJECT_B (IDOR) => 403 FORBIDDEN_PROJECT
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    const idorRes = await getClientPortalOverview(CLIENT_USER, PROJECT_B);
    expect(idorRes.ok).toBe(false);
    if (!idorRes.ok) {
      expect(idorRes.status).toBe(403);
      expect(idorRes.code).toBe("FORBIDDEN_PROJECT");
    }
  });

  it("loads only authorized approved evidence, signs approved URLs with 120s TTL, and never exposes storage_path", async () => {
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);

    const createSignedUrl = vi.fn(async () => ({
      data: { signedUrl: "https://storage.example/object/sign/client-approved-token?exp=120" },
      error: null,
    }));

    const serverRpcSpy = vi.fn(async (fn: string) => {
      if (fn === "get_project_sites") {
        return {
          data: [
            {
              id: SITE_A,
              project_id: PROJECT_A,
              name: "Site A-01",
              address: "Industrial Zone",
              timezone: "Asia/Karachi",
              latitude: null,
              longitude: null,
              radius_meters: null,
              notes: null,
              created_by: null,
            },
          ],
          error: null,
        };
      }
      if (fn === "get_client_project_milestones") {
        return {
          data: [
            {
              id: MILESTONE_1,
              project_id: PROJECT_A,
              site_id: SITE_A,
              title: "Array Racking",
              due_at: "2026-12-05T18:00:00Z",
              status: "approved",
              approved_submission_id: APPROVED_SUB_1,
              reviewed_at: "2026-12-05T19:00:00Z",
            },
            {
              id: MILESTONE_2,
              project_id: PROJECT_A,
              site_id: SITE_A,
              title: "Inverter Wiring",
              due_at: "2026-12-08T18:00:00Z",
              status: "pending",
              approved_submission_id: null,
              reviewed_at: null,
            },
            {
              id: MILESTONE_3,
              project_id: PROJECT_A,
              site_id: SITE_A,
              title: "Commissioning",
              due_at: "2026-12-10T18:00:00Z",
              status: "pending",
              approved_submission_id: null,
              reviewed_at: null,
            },
          ],
          error: null,
        };
      }
      if (fn === "get_client_project_policies") {
        return {
          data: [
            {
              project_id: PROJECT_A,
              client_can_view_gps: false,
              client_can_view_duplicate_flags: false,
              client_can_view_penalties: false,
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    const serverFromSpy = vi.fn((table: string) => {
      if (table === "projects") {
        return makeQueryBuilder({
          data: [
            {
              id: PROJECT_A,
              name: "SunGrid Commercial 250kW",
              code: "SG-250",
              description: "Commercial solar project",
              status: "active",
            },
          ],
        });
      }
      if (table === "penalty_assessments") {
        return makeQueryBuilder({ data: [] });
      }
      // Base tables (sites, milestones, project_policies) must NOT be queried for client portal overview
      return makeQueryBuilder({ data: [] });
    });

    mockCreateServerSupabaseClient.mockResolvedValue({
      from: serverFromSpy,
      rpc: serverRpcSpy,
    });

    mockCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn(async () => ({
        data: [
          {
            submission_id: APPROVED_SUB_1,
            project_id: PROJECT_A,
            milestone_id: MILESTONE_1,
            milestone_title: "Array Racking",
            milestone_due_at: "2026-12-05T18:00:00Z",
            site_id: SITE_A,
            site_name: "Site A-01",
            site_timezone: "Asia/Karachi",
            storage_path: `${PROJECT_A}/${MILESTONE_1}/approved-photo.jpg`,
            mime_type: "image/jpeg",
            image_width: 1600,
            image_height: 1200,
            received_at: "2026-12-05T14:00:00Z",
            approved_at: "2026-12-05T19:00:00Z",
            location_status: null, // masked by policy
            distance_from_site_meters: null,
            duplicate_status: null,
          },
        ],
        error: null,
      })),
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    });

    const overviewRes = await getClientPortalOverview(CLIENT_USER);
    expect(overviewRes.ok).toBe(true);
    expect(serverFromSpy).not.toHaveBeenCalledWith("sites");
    expect(serverFromSpy).not.toHaveBeenCalledWith("milestones");
    expect(serverFromSpy).not.toHaveBeenCalledWith("project_policies");
    expect(serverRpcSpy).toHaveBeenCalledWith("get_project_sites", {
      p_project_id: PROJECT_A,
    });
    expect(serverRpcSpy).toHaveBeenCalledWith("get_client_project_milestones", {
      p_project_id: PROJECT_A,
    });
    expect(serverRpcSpy).toHaveBeenCalledWith("get_client_project_policies", {
      p_project_id: PROJECT_A,
    });
    if (overviewRes.ok) {
      expect(overviewRes.data.aggregate).toEqual({
        assignedProjects: 1,
        totalMilestones: 3,
        completedMilestones: 1,
        pendingMilestones: 2,
        approvedEvidenceCount: 1,
        overallProgressPercent: 33,
      });

      // Only the approved submission's path was signed with 120s TTL
      expect(createSignedUrl).toHaveBeenCalledTimes(1);
      expect(createSignedUrl).toHaveBeenCalledWith(
        `${PROJECT_A}/${MILESTONE_1}/approved-photo.jpg`,
        CLIENT_SIGNED_URL_TTL_SECONDS
      );

      // Zero storage_path or internal "rejected" status exposed to the client payload
      const serialized = JSON.stringify(overviewRes.data);
      expect(serialized).not.toContain("approved-photo.jpg");
      expect(serialized).not.toContain("storage_path");
      expect(
        overviewRes.data.milestones.every(
          (m) => m.status === "approved" || m.status === "pending"
        )
      ).toBe(true);
      expect(overviewRes.data.milestones[1].approvedAt).toBeNull();
    }
  });

  it("returns uniform 404 EVIDENCE_NOT_FOUND for pending, cross-project, and nonexistent submissions while blocking worker-only callers with 403", async () => {
    const createSignedUrl = vi.fn();
    const expectedNotFound = {
      ok: false,
      status: 404,
      code: "EVIDENCE_NOT_FOUND",
      message: "Approved evidence record not found.",
    };

    // 1) Pending submission in authorized Project A => uniform 404 EVIDENCE_NOT_FOUND + no createSignedUrl call
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: PENDING_SUB_2,
            project_id: PROJECT_A,
            milestone_id: MILESTONE_3,
            review_status: "pending_review",
            storage_path: `${PROJECT_A}/${MILESTONE_3}/unapproved.jpg`,
          },
        })
      ),
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    });
    mockVerifyProjectRole.mockResolvedValueOnce("client");

    const pendingRes = await getClientApprovedEvidenceDetail(
      CLIENT_USER,
      PENDING_SUB_2
    );
    expect(pendingRes).toEqual(expectedNotFound);
    expect(createSignedUrl).not.toHaveBeenCalled();

    // 2) Rejected submission from unauthorized Project B => identical 404 EVIDENCE_NOT_FOUND + no createSignedUrl call
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: REJECTED_SUB_3,
            project_id: PROJECT_B,
            milestone_id: MILESTONE_2,
            review_status: "rejected",
            storage_path: `${PROJECT_B}/secret-rejected.jpg`,
          },
        })
      ),
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    });
    mockVerifyProjectRole.mockResolvedValueOnce(null);

    const idorDetailRes = await getClientApprovedEvidenceDetail(
      CLIENT_USER,
      REJECTED_SUB_3
    );
    expect(idorDetailRes).toEqual(expectedNotFound);
    expect(createSignedUrl).not.toHaveBeenCalled();

    // 3) Nonexistent submission UUID => identical 404 EVIDENCE_NOT_FOUND
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => makeQueryBuilder({ data: null })),
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    });

    const missingRes = await getClientApprovedEvidenceDetail(
      CLIENT_USER,
      "99999999-9999-4999-8999-999999999999"
    );
    expect(missingRes).toEqual(expectedNotFound);
    expect(createSignedUrl).not.toHaveBeenCalled();

    // 4) Worker-only user => 403 FORBIDDEN upfront without touching submissions or storage
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    const workerFrom = vi.fn();
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: workerFrom,
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    });

    const workerRes = await getClientApprovedEvidenceDetail(
      WORKER_USER,
      APPROVED_SUB_1
    );
    expect(workerRes.ok).toBe(false);
    if (!workerRes.ok) {
      expect(workerRes.status).toBe(403);
      expect(workerRes.code).toBe("FORBIDDEN");
    }
    expect(workerFrom).not.toHaveBeenCalled();
    expect(createSignedUrl).not.toHaveBeenCalled();
  });
});
