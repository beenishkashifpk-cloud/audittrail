import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();
const mockCheckRateLimit = vi.fn();

vi.mock("@/lib/server/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/server/auth")>(
    "@/lib/server/auth"
  );
  return {
    ...actual,
    getAuthenticatedContext: (...args: unknown[]) =>
      mockGetAuthenticatedContext(...args),
    getUserProjectMemberships: (...args: unknown[]) =>
      mockGetUserProjectMemberships(...args),
    verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

import { GET as authMeRoute } from "@/app/api/auth/me/route";
import { POST as createProjectRoute } from "@/app/api/projects/route";
import { GET as managerReviewsRoute } from "@/app/api/manager/reviews/route";
import { GET as managerPenaltiesRoute } from "@/app/api/manager/penalties/route";
import { GET as workerSubmissionsRoute } from "@/app/api/worker/submissions/route";
import { GET as clientOverviewRoute } from "@/app/api/client/overview/route";
import { GET as clientEvidenceDetailRoute } from "@/app/api/client/evidence/[submissionId]/route";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const SUB_A = "55555555-5555-4555-8555-555555555555";
const USER_UNASSIGNED = "10000000-0000-4000-8000-000000000001";
const USER_MANAGER = "10000000-0000-4000-8000-000000000002";
const USER_WORKER = "10000000-0000-4000-8000-000000000003";
const USER_CLIENT = "10000000-0000-4000-8000-000000000004";
const USER_ADMIN = "10000000-0000-4000-8000-000000000005";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function makeCtx(userId: string, accountRole: "member" | "admin" = "member") {
  return {
    userId,
    email: `${accountRole}@audittrail.example`,
    profile: {
      id: userId,
      full_name: `Test ${accountRole}`,
      email: `${accountRole}@audittrail.example`,
      account_role: accountRole,
      created_at: "2026-12-26T00:00:00Z",
      updated_at: "2026-12-26T00:00:00Z",
    },
  };
}

describe("Option A: Strict Role Provisioning, Routing, API & RPC Authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 9,
      limit: 10,
      windowSeconds: 3600,
    });
  });

  it("routes each role and unassigned/admin account to the exact authorized workspace", async () => {
    expect(resolveWorkspaceForMemberships([], "member")).toBe("/welcome");
    expect(
      resolveWorkspaceForMemberships([{ project_id: PROJECT_A, role: "manager" }])
    ).toBe("/manager");
    expect(
      resolveWorkspaceForMemberships([{ project_id: PROJECT_A, role: "worker" }])
    ).toBe("/worker");
    expect(
      resolveWorkspaceForMemberships([{ project_id: PROJECT_A, role: "client" }])
    ).toBe("/client");
    expect(resolveWorkspaceForMemberships([], "admin")).toBe("/admin");
    expect(
      resolveWorkspaceForMemberships(
        [{ project_id: PROJECT_A, role: "manager" }],
        "admin"
      )
    ).toBe("/admin");

    // GET /api/auth/me for unassigned member
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_UNASSIGNED, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([]);
    const unassignedRes = await authMeRoute();
    const unassignedJson = await unassignedRes.json();
    expect(unassignedRes.status).toBe(200);
    expect(unassignedJson.data.defaultWorkspace).toBe("/welcome");
    expect(unassignedJson.data.canCreateProjects).toBe(false);

    // GET /api/auth/me for worker
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_WORKER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    const workerRes = await authMeRoute();
    const workerJson = await workerRes.json();
    expect(workerJson.data.defaultWorkspace).toBe("/worker");
    expect(workerJson.data.canCreateProjects).toBe(false);

    // GET /api/auth/me for client
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_CLIENT, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    const clientRes = await authMeRoute();
    const clientJson = await clientRes.json();
    expect(clientJson.data.defaultWorkspace).toBe("/client");
    expect(clientJson.data.canCreateProjects).toBe(false);

    // GET /api/auth/me for manager
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_MANAGER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "manager" },
    ]);
    const mgrRes = await authMeRoute();
    const mgrJson = await mgrRes.json();
    expect(mgrJson.data.defaultWorkspace).toBe("/manager");
    expect(mgrJson.data.canCreateProjects).toBe(true);
  });

  it("blocks unassigned, worker, and client users from unauthorized API routes with 403", async () => {
    // Unassigned user blocked from ALL role-scoped APIs
    mockGetAuthenticatedContext.mockResolvedValue(
      makeCtx(USER_UNASSIGNED, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValue([]);

    expect(
      (await managerReviewsRoute(new Request("http://localhost/api/manager/reviews")))
        .status
    ).toBe(403);
    expect(
      (await managerPenaltiesRoute(new Request("http://localhost/api/manager/penalties")))
        .status
    ).toBe(403);
    expect((await workerSubmissionsRoute()).status).toBe(403);
    expect(
      (await clientOverviewRoute(new Request("http://localhost/api/client/overview")))
        .status
    ).toBe(403);
    expect(
      (
        await clientEvidenceDetailRoute(
          new Request(`http://localhost/api/client/evidence/${SUB_A}`),
          { params: Promise.resolve({ submissionId: SUB_A }) }
        )
      ).status
    ).toBe(403);

    // Worker blocked from Manager and Client APIs
    mockGetAuthenticatedContext.mockResolvedValue(makeCtx(USER_WORKER, "member"));
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    expect(
      (await managerReviewsRoute(new Request("http://localhost/api/manager/reviews")))
        .status
    ).toBe(403);
    expect(
      (await managerPenaltiesRoute(new Request("http://localhost/api/manager/penalties")))
        .status
    ).toBe(403);
    expect(
      (await clientOverviewRoute(new Request("http://localhost/api/client/overview")))
        .status
    ).toBe(403);
    expect(
      (
        await clientEvidenceDetailRoute(
          new Request(`http://localhost/api/client/evidence/${SUB_A}`),
          { params: Promise.resolve({ submissionId: SUB_A }) }
        )
      ).status
    ).toBe(403);

    // Client blocked from Manager and Worker APIs
    mockGetAuthenticatedContext.mockResolvedValue(makeCtx(USER_CLIENT, "member"));
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);
    expect(
      (await managerReviewsRoute(new Request("http://localhost/api/manager/reviews")))
        .status
    ).toBe(403);
    expect(
      (await managerPenaltiesRoute(new Request("http://localhost/api/manager/penalties")))
        .status
    ).toBe(403);
    expect((await workerSubmissionsRoute()).status).toBe(403);
  });

  it("restricts POST /api/projects strictly to existing Managers and Admins", async () => {
    const rpc = vi.fn(async () => ({
      data: { id: PROJECT_A, name: "Solar Site" },
      error: null,
    }));
    mockCreateServerSupabaseClient.mockResolvedValue({ rpc });

    const reqBody = () =>
      new Request("http://localhost/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Solar Site" }),
      });

    // Unassigned user -> 403
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_UNASSIGNED, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([]);
    expect((await createProjectRoute(reqBody())).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();

    // Worker -> 403
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_WORKER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    expect((await createProjectRoute(reqBody())).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();

    // Client -> 403
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_CLIENT, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "client" },
    ]);
    expect((await createProjectRoute(reqBody())).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();

    // Existing Manager -> 201
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_MANAGER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "manager" },
    ]);
    expect((await createProjectRoute(reqBody())).status).toBe(201);
    expect(rpc).toHaveBeenCalledTimes(1);

    // Explicit Admin -> 201
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_ADMIN, "admin")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([]);
    expect((await createProjectRoute(reqBody())).status).toBe(201);
    expect(rpc).toHaveBeenCalledTimes(2);

    // Rate-limited Manager -> 429 RATE_LIMITED (RPC not called)
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_MANAGER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "manager" },
    ]);
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 10,
      windowSeconds: 3600,
    });
    const limitedRes = await createProjectRoute(reqBody());
    expect(limitedRes.status).toBe(429);
    expect(rpc).toHaveBeenCalledTimes(2);

    // Rate-limit service unavailable -> 503 fail-closed (RPC not called)
    mockGetAuthenticatedContext.mockResolvedValueOnce(
      makeCtx(USER_MANAGER, "member")
    );
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "manager" },
    ]);
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      unavailable: true,
      remaining: 0,
      limit: 10,
      windowSeconds: 3600,
    });
    const unavailableRes = await createProjectRoute(reqBody());
    expect(unavailableRes.status).toBe(503);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "POST:/api/projects",
        failClosed: true,
      })
    );
  });

  it("removes all memberships.length > 0 bypasses and fabricated badges from dashboard pages", () => {
    const dashboardPages = [
      "app/manager/page.tsx",
      "app/manager/projects/page.tsx",
      "app/manager/reviews/page.tsx",
      "app/manager/reviews/[submissionId]/page.tsx",
      "app/manager/penalties/page.tsx",
      "app/worker/page.tsx",
      "app/worker/capture/page.tsx",
      "app/worker/submissions/page.tsx",
      "app/client/page.tsx",
      "app/client/evidence/page.tsx",
      "app/client/evidence/[submissionId]/page.tsx",
    ];

    for (const file of dashboardPages) {
      const src = readRepoFile(file);
      expect(src, `${file} still contains memberships.length > 0 bypass`).not.toContain(
        "memberships.length > 0 &&"
      );
      expect(src, `${file} still fabricates Manager (New Workspace)`).not.toContain(
        "Manager (New Workspace)"
      );
    }

    expect(readRepoFile("app/manager/page.tsx")).toContain(
      'if (!rolesSet.has("manager") && !isAdmin)'
    );
    expect(readRepoFile("app/worker/page.tsx")).toContain(
      'if (!rolesSet.has("worker"))'
    );
    expect(readRepoFile("app/client/page.tsx")).toContain(
      'if (!rolesSet.has("client") && !rolesSet.has("manager"))'
    );

    const welcomePage = readRepoFile("app/welcome/page.tsx");
    const welcomeClient = readRepoFile("components/welcome/welcome-client.tsx");
    expect(welcomePage).toContain('if (workspace !== "/welcome")');
    expect(welcomeClient).toContain("Pending Project Access");
    expect(welcomeClient).not.toContain("Create Project");
    expect(welcomeClient).not.toContain("Manager (New Workspace)");

    const authPortal = readRepoFile("components/auth/auth-portal.tsx");
    expect(authPortal).not.toContain("next=/manager");
    expect(authPortal).not.toContain('router.push("/manager")');
  });

  it("enforces strict Manager/Admin authorization inside migration 0014 create_project_with_owner RPC", () => {
    const mig14 = readRepoFile(
      "supabase/migrations/0014_restrict_project_creation_to_managers_and_admins.sql"
    );
    expect(mig14).toContain("CREATE OR REPLACE FUNCTION public.create_project_with_owner");
    expect(mig14).toContain("SECURITY DEFINER");
    expect(mig14).toContain("SET search_path = public");
    expect(mig14).toContain("p.account_role = 'admin'");
    expect(mig14).toContain("pm.role = 'manager'");
    expect(mig14).toContain("USING ERRCODE = '42501'");
    expect(mig14).toContain(
      "REVOKE ALL ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC, anon;"
    );
    expect(mig14).toContain(
      "GRANT EXECUTE ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) TO authenticated;"
    );
  });
});
