import fs from "node:fs";
import path from "node:path";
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
  getClientApprovedEvidenceDetail,
  getClientPortalOverview,
} from "@/lib/server/client-portal";
import * as overviewRoute from "@/app/api/client/overview/route";
import * as evidenceRoute from "@/app/api/client/evidence/route";
import * as detailRoute from "@/app/api/client/evidence/[submissionId]/route";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const SITE_A = "33333333-3333-4333-8333-333333333331";
const SITE_B = "33333333-3333-4333-8333-333333333332";
const MILESTONE_A = "44444444-4444-4444-8444-444444444441";
const MILESTONE_B = "44444444-4444-4444-8444-444444444442";
const SUB_A = "55555555-5555-4555-8555-555555555551";
const SUB_B = "55555555-5555-4555-8555-555555555552";
const CLIENT_A = "66666666-6666-4666-8666-666666666661";
const MANAGER_A = "77777777-7777-4777-8777-777777777771";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function makeScopedMockSupabase() {
  const allProjects = [
    {
      id: PROJECT_A,
      name: "Client A Solar Project",
      code: "CL-A",
      description: "Project owned by Client A",
      status: "active",
    },
    {
      id: PROJECT_B,
      name: "Client B Confidential Project",
      code: "CL-B",
      description: "Project owned by Client B",
      status: "active",
    },
  ];

  const makeProjectsBuilder = () => {
    let filterIds: string[] | null = null;
    const builder: Record<string, unknown> = {};
    builder.select = vi.fn(() => builder);
    builder.in = vi.fn((col: string, ids: string[]) => {
      if (col === "id") filterIds = ids;
      return builder;
    });
    builder.order = vi.fn(() => builder);
    builder.then = (onFulfilled: (v: unknown) => unknown) => {
      const rows = filterIds
        ? allProjects.filter((p) => filterIds!.includes(p.id))
        : allProjects;
      return Promise.resolve({ data: rows, error: null }).then(onFulfilled);
    };
    return builder;
  };

  const serverClient = {
    from: vi.fn((table: string) => {
      if (table === "projects") return makeProjectsBuilder();
      const empty: Record<string, unknown> = {};
      empty.select = vi.fn(() => empty);
      empty.in = vi.fn(() => empty);
      empty.then = (onFulfilled: (v: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(onFulfilled);
      return empty;
    }),
    rpc: vi.fn(async (fnName: string, args: { p_project_id: string }) => {
      if (fnName === "get_project_sites") {
        if (args.p_project_id === PROJECT_A) {
          return {
            data: [{ id: SITE_A, project_id: PROJECT_A, name: "Site A", address: null, timezone: "UTC" }],
            error: null,
          };
        }
        if (args.p_project_id === PROJECT_B) {
          return {
            data: [{ id: SITE_B, project_id: PROJECT_B, name: "Site B", address: null, timezone: "UTC" }],
            error: null,
          };
        }
      }
      if (fnName === "get_client_project_milestones") {
        if (args.p_project_id === PROJECT_A) {
          return {
            data: [
              {
                id: MILESTONE_A,
                project_id: PROJECT_A,
                site_id: SITE_A,
                title: "Inverter A",
                due_at: "2027-01-10T00:00:00Z",
                status: "approved",
                approved_submission_id: SUB_A,
                reviewed_at: "2027-01-01T00:00:00Z",
              },
            ],
            error: null,
          };
        }
        if (args.p_project_id === PROJECT_B) {
          return {
            data: [
              {
                id: MILESTONE_B,
                project_id: PROJECT_B,
                site_id: SITE_B,
                title: "Inverter B",
                due_at: "2027-01-10T00:00:00Z",
                status: "approved",
                approved_submission_id: SUB_B,
                reviewed_at: "2027-01-01T00:00:00Z",
              },
            ],
            error: null,
          };
        }
      }
      if (fnName === "get_client_project_policies") {
        return {
          data: [{ project_id: args.p_project_id, client_can_view_penalties: false }],
          error: null,
        };
      }
      return { data: [], error: null };
    }),
  };

  const adminClient = {
    from: vi.fn((table: string) => {
      if (table === "submissions") {
        const subBuilder: Record<string, unknown> = {};
        let targetId = "";
        subBuilder.select = vi.fn(() => subBuilder);
        subBuilder.eq = vi.fn((col: string, val: string) => {
          if (col === "id") targetId = val;
          return subBuilder;
        });
        subBuilder.maybeSingle = vi.fn(async () => {
          if (targetId === SUB_B) {
            return {
              data: {
                id: SUB_B,
                project_id: PROJECT_B,
                milestone_id: MILESTONE_B,
                review_status: "approved",
                storage_path: `${PROJECT_B}/secret.jpg`,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        });
        return subBuilder;
      }
      return {};
    }),
    rpc: vi.fn(async (fnName: string, args: { p_project_id?: string }) => {
      if (fnName === "get_client_approved_evidence_records") {
        if (args.p_project_id === PROJECT_A) {
          return {
            data: [
              {
                submission_id: SUB_A,
                project_id: PROJECT_A,
                milestone_id: MILESTONE_A,
                milestone_title: "Inverter A",
                milestone_due_at: "2027-01-10T00:00:00Z",
                site_id: SITE_A,
                site_name: "Site A",
                site_timezone: "UTC",
                storage_path: `${PROJECT_A}/a.jpg`,
                mime_type: "image/jpeg",
                image_width: 800,
                image_height: 600,
                received_at: "2027-01-01T00:00:00Z",
                approved_at: "2027-01-01T01:00:00Z",
                location_status: null,
                distance_from_site_meters: null,
                duplicate_status: null,
              },
            ],
            error: null,
          };
        }
      }
      return { data: [], error: null };
    }),
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(async (p: string) => ({
          data: { signedUrl: `https://signed.test/${p}` },
          error: null,
        })),
      })),
    },
  };

  return { serverClient, adminClient };
}

describe("Client project isolation and My Projects UX guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("1 & 2. Client A sees ONLY Client A's assigned project and never Client B's project", async () => {
    const { serverClient, adminClient } = makeScopedMockSupabase();
    mockCreateServerSupabaseClient.mockResolvedValue(serverClient);
    mockCreateAdminSupabaseClient.mockReturnValue(adminClient);
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);

    const res = await getClientPortalOverview(CLIENT_A);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.projects.map((p) => p.id)).toEqual([PROJECT_A]);
      expect(res.data.projects.map((p) => p.name)).not.toContain(
        "Client B Confidential Project"
      );
      expect(res.data.approvedEvidence.map((e) => e.projectId)).toEqual([PROJECT_A]);
      expect(res.data.milestones.map((m) => m.projectId)).toEqual([PROJECT_A]);
    }
  });

  it("3. Client A cannot access Client B's project or evidence through direct API or query param", async () => {
    const { serverClient, adminClient } = makeScopedMockSupabase();
    mockCreateServerSupabaseClient.mockResolvedValue(serverClient);
    mockCreateAdminSupabaseClient.mockReturnValue(adminClient);
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: CLIENT_A,
      email: "client.a@example.com",
      profile: null,
    });
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);
    mockVerifyProjectRole.mockResolvedValue(null);

    const overviewRes = await overviewRoute.GET(
      new Request(`https://audittrail.test/api/client/overview?projectId=${PROJECT_B}`)
    );
    expect(overviewRes.status).toBe(403);
    expect((await overviewRes.json()).code).toBe("FORBIDDEN_PROJECT");

    const evidenceRes = await evidenceRoute.GET(
      new Request(`https://audittrail.test/api/client/evidence?projectId=${PROJECT_B}`)
    );
    expect(evidenceRes.status).toBe(403);
    expect((await evidenceRes.json()).code).toBe("FORBIDDEN_PROJECT");

    const invalidRes = await overviewRoute.GET(
      new Request("https://audittrail.test/api/client/overview?projectId=not-a-uuid")
    );
    expect(invalidRes.status).toBe(400);
    expect((await invalidRes.json()).code).toBe("INVALID_PROJECT_ID");

    const detailRes = await detailRoute.GET(
      new Request(`https://audittrail.test/api/client/evidence/${SUB_B}`),
      { params: Promise.resolve({ submissionId: SUB_B }) }
    );
    expect(detailRes.status).toBe(404);
    expect(adminClient.storage.from).not.toHaveBeenCalled();

    // Direct helper check also blocks unassigned submission with uniform 404
    const helperDetail = await getClientApprovedEvidenceDetail(CLIENT_A, SUB_B);
    expect(helperDetail.ok).toBe(false);
    if (!helperDetail.ok) {
      expect(helperDetail.status).toBe(404);
    }
  });

  it("4. Manager preview access remains functional on managed project while blocking unassigned project", async () => {
    const { serverClient, adminClient } = makeScopedMockSupabase();
    mockCreateServerSupabaseClient.mockResolvedValue(serverClient);
    mockCreateAdminSupabaseClient.mockReturnValue(adminClient);
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "manager" },
    ]);

    const allowed = await getClientPortalOverview(MANAGER_A, PROJECT_A);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.data.projects.map((p) => p.id)).toEqual([PROJECT_A]);
    }

    const denied = await getClientPortalOverview(MANAGER_A, PROJECT_B);
    expect(denied.ok).toBe(false);
    if (!denied.ok) {
      expect(denied.status).toBe(403);
      expect(denied.code).toBe("FORBIDDEN_PROJECT");
    }
  });

  it("renames Client-facing All Projects labels to My Projects and forwards ?projectId= in both Client SSR pages", () => {
    const clientDash = readRepoFile("components/client/client-dashboard-client.tsx");
    const clientGallery = readRepoFile(
      "components/client/client-evidence-gallery-client.tsx"
    );
    const overviewPage = readRepoFile("app/client/page.tsx");
    const galleryPage = readRepoFile("app/client/evidence/page.tsx");

    expect(clientDash).not.toContain("All Projects");
    expect(clientDash).toContain("<option value=\"\">My Projects</option>");
    expect(clientDash).toContain("My Projects (${overview.aggregate.assignedProjects})");

    expect(clientGallery).not.toContain("All Projects");
    expect(clientGallery).toContain("<option value=\"\">My Projects</option>");
    expect(clientGallery).toContain("initialProjectId");

    expect(overviewPage).toContain("searchParams");
    expect(overviewPage).toContain("getClientPortalOverview(ctx.userId, rawProjectId)");
    expect(overviewPage).toContain("Project Access Denied");
    expect(overviewPage).toContain("Project Not Found");
    expect(overviewPage).toContain("Back to My Projects");

    expect(galleryPage).toContain("searchParams");
    expect(galleryPage).toContain("getClientPortalOverview(ctx.userId, rawProjectId)");
    expect(galleryPage).toContain("Project Access Denied");
    expect(galleryPage).toContain("Project Not Found");
    expect(galleryPage).toContain("initialProjectId={rawProjectId ?? \"\"}");
  });
});
