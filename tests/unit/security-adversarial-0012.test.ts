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

import { GET as getProjectRoute } from "@/app/api/projects/[projectId]/route";
import { POST as postMemberRoute } from "@/app/api/projects/[projectId]/members/route";

const PROJ_A = "11111111-1111-4111-8111-111111111111";
const PROJ_B = "22222222-2222-4222-8222-222222222222";
const MGR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKER_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CLIENT_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MGR_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const MILE_A = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const MILE_B = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const m1Sql = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0001_core_schema_and_rls.sql"),
  "utf8"
);
const m12Sql = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0012_harden_rls_helper_auth_checks.sql"
  ),
  "utf8"
);

function stripComments(sql: string): string {
  return sql.replace(/--[^\r\n]*|\/\*[\s\S]*?\*\//g, " ");
}

function extractHeader(sql: string, fnName: string): string {
  const clean = stripComments(sql);
  const re = new RegExp(
    `CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fnName}\\s*\\([^)]*\\)[\\s\\S]*?AS\\s*\\$\\$`,
    "i"
  );
  const m = clean.match(re);
  return m ? m[0].replace(/\s+/g, " ").trim() : "";
}

/**
 * Pure PostgreSQL 3-valued-logic mirror of the hardened 0012 helper predicates.
 * Used strictly for local adversarial edge-case verification — does NOT replace
 * real PostgreSQL 17 integration tests against Supabase/Docker PG17.
 */
type JwtContext = {
  claimRole?: string | null;
  claimsJson?: string | null;
  authUid?: string | null;
};

type DbFixture = {
  members: Array<{ project_id: string; user_id: string; role: string }>;
  assignments: Array<{
    milestone_id: string;
    worker_id: string;
    status: string;
  }>;
};

const fixture: DbFixture = {
  members: [
    { project_id: PROJ_A, user_id: MGR_A, role: "manager" },
    { project_id: PROJ_A, user_id: WORKER_A, role: "worker" },
    { project_id: PROJ_A, user_id: CLIENT_A, role: "client" },
    { project_id: PROJ_B, user_id: MGR_B, role: "manager" },
  ],
  assignments: [
    { milestone_id: MILE_A, worker_id: WORKER_A, status: "active" },
    { milestone_id: MILE_B, worker_id: WORKER_A, status: "revoked" },
  ],
};

function resolveEffectiveRole(ctx: JwtContext): string | null {
  const direct = ctx.claimRole && ctx.claimRole !== "" ? ctx.claimRole : null;
  if (direct !== null) return direct;
  if (ctx.claimsJson) {
    try {
      const parsed = JSON.parse(ctx.claimsJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const r = (parsed as Record<string, unknown>).role;
        return typeof r === "string" ? r : null;
      }
      return null;
    } catch {
      return null; // matches pg_input_is_valid(..., 'jsonb') returning false
    }
  }
  return null;
}

function actorAllowed(ctx: JwtContext, targetActorId: string | null): boolean {
  if (targetActorId === null) return false;
  const isServiceRole = resolveEffectiveRole(ctx) === "service_role";
  const matchesUid =
    ctx.authUid !== null &&
    ctx.authUid !== undefined &&
    ctx.authUid === targetActorId;
  return Boolean(isServiceRole || matchesUid);
}

function evalIsProjectMember(
  ctx: JwtContext,
  pProjectId: string | null,
  pUserId: string | null
): boolean {
  if (pUserId === null || !actorAllowed(ctx, pUserId)) return false;
  return fixture.members.some(
    (m) => m.project_id === pProjectId && m.user_id === pUserId
  );
}

function evalHasProjectRole(
  ctx: JwtContext,
  pProjectId: string | null,
  pUserId: string | null,
  pRoles: string[] | null
): boolean {
  if (pUserId === null || !actorAllowed(ctx, pUserId)) return false;
  if (!pRoles) return false;
  return fixture.members.some(
    (m) =>
      m.project_id === pProjectId &&
      m.user_id === pUserId &&
      pRoles.includes(m.role)
  );
}

function evalIsAssignedWorker(
  ctx: JwtContext,
  pMilestoneId: string | null,
  pUserId: string | null
): boolean {
  if (pUserId === null || !actorAllowed(ctx, pUserId)) return false;
  return fixture.assignments.some(
    (a) =>
      a.milestone_id === pMilestoneId &&
      a.worker_id === pUserId &&
      a.status === "active"
  );
}

function evalCanViewProfile(
  ctx: JwtContext,
  pTargetUserId: string | null,
  pViewerId: string | null
): boolean {
  if (pTargetUserId === null || pViewerId === null || !actorAllowed(ctx, pViewerId)) {
    return false;
  }
  if (pTargetUserId === pViewerId) return true;
  return fixture.members.some(
    (mgr) =>
      mgr.user_id === pViewerId &&
      mgr.role === "manager" &&
      fixture.members.some(
        (mem) =>
          mem.project_id === mgr.project_id && mem.user_id === pTargetUserId
      )
  );
}

describe("Adversarial Security Audit: 0012 Helper Parity, 3VL Edge Cases & API Scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 29,
      limit: 30,
      windowSeconds: 600,
    });
  });

  it("matches exact 0001 signatures, parameter names, types, STABLE, SECURITY DEFINER, and search_path", () => {
    for (const fn of [
      "is_project_member",
      "has_project_role",
      "is_assigned_worker",
      "can_view_profile",
    ]) {
      const h1 = extractHeader(m1Sql, fn);
      const h12 = extractHeader(m12Sql, fn);
      expect(h1, `Missing ${fn} in 0001`).not.toBe("");
      expect(h12, `Header drift detected for ${fn} in 0012`).toBe(h1);
    }
    expect(m12Sql).toContain("pg_input_is_valid(");
    expect(m12Sql).toContain("p_target_user_id IS NOT NULL");
    expect(m12Sql).not.toContain("LIKE '{%'");
  });

  it("denies cross-user UUID probing, NULL inputs, unauthenticated calls, and malformed JWT claims", () => {
    const workerCtx: JwtContext = { claimRole: "authenticated", authUid: WORKER_A };
    const mgrACtx: JwtContext = { claimRole: "authenticated", authUid: MGR_A };
    const anonCtx: JwtContext = { claimRole: "anon", authUid: null };
    const unauthCtx: JwtContext = { claimRole: null, claimsJson: null, authUid: null };
    const malformedClaimsCtx: JwtContext = {
      claimRole: null,
      claimsJson: "{broken-json",
      authUid: null,
    };

    // Legitimate own-UUID checks still pass
    expect(evalIsProjectMember(mgrACtx, PROJ_A, MGR_A)).toBe(true);
    expect(evalHasProjectRole(mgrACtx, PROJ_A, MGR_A, ["manager"])).toBe(true);
    expect(evalIsAssignedWorker(workerCtx, MILE_A, WORKER_A)).toBe(true);
    expect(evalIsAssignedWorker(workerCtx, MILE_B, WORKER_A)).toBe(false); // revoked
    expect(evalCanViewProfile(mgrACtx, WORKER_A, MGR_A)).toBe(true);
    expect(evalCanViewProfile(mgrACtx, MGR_B, MGR_A)).toBe(false); // cross-project manager

    // Cross-user UUID probing DENIED
    expect(evalIsProjectMember(workerCtx, PROJ_A, MGR_A)).toBe(false);
    expect(evalIsProjectMember(workerCtx, PROJ_B, MGR_B)).toBe(false);
    expect(evalHasProjectRole(workerCtx, PROJ_A, MGR_A, ["manager"])).toBe(false);
    expect(evalIsAssignedWorker(mgrACtx, MILE_A, WORKER_A)).toBe(false);
    expect(evalCanViewProfile(workerCtx, WORKER_A, MGR_A)).toBe(false);

    // NULL / unauthenticated / anon / malformed claims return boolean FALSE (never NULL)
    for (const ctx of [anonCtx, unauthCtx, malformedClaimsCtx, mgrACtx]) {
      expect(evalIsProjectMember(ctx, PROJ_A, null)).toBe(false);
      expect(evalHasProjectRole(ctx, PROJ_A, null, ["manager"])).toBe(false);
      expect(evalIsAssignedWorker(ctx, MILE_A, null)).toBe(false);
      expect(evalCanViewProfile(ctx, null, ctx.authUid ?? null)).toBe(false);
      expect(evalCanViewProfile(ctx, WORKER_A, null)).toBe(false);
    }
    expect(evalIsProjectMember(unauthCtx, PROJ_A, MGR_A)).toBe(false);
    expect(evalIsProjectMember(malformedClaimsCtx, PROJ_A, MGR_A)).toBe(false);
    expect(evalHasProjectRole(mgrACtx, PROJ_A, MGR_A, null)).toBe(false);

    // service_role works via BOTH request.jwt.claim.role and request.jwt.claims JSON
    for (const svcCtx of [
      { claimRole: "service_role", authUid: null },
      { claimRole: "", claimsJson: JSON.stringify({ role: "service_role" }), authUid: null },
    ] satisfies JwtContext[]) {
      expect(evalIsAssignedWorker(svcCtx, MILE_A, WORKER_A)).toBe(true);
      expect(evalHasProjectRole(svcCtx, PROJ_A, CLIENT_A, ["client", "manager"])).toBe(true);
      expect(evalCanViewProfile(svcCtx, WORKER_A, MGR_A)).toBe(true);
      expect(evalIsProjectMember(svcCtx, PROJ_A, null)).toBe(false);
    }
  });

  it("strips internal milestone review notes, thresholds, and hidden site GPS for client role on GET /api/projects/[projectId]", async () => {
    const fakeMilestone = {
      id: MILE_A,
      project_id: PROJ_A,
      site_id: "site-1",
      title: "Panel Mounting",
      description: "Roof array",
      due_at: "2026-12-30T00:00:00Z",
      status: "rejected",
      submission_count: 2,
      approved_submission_id: "sub-old",
      reviewed_by: MGR_A,
      reviewed_at: "2026-12-20T00:00:00Z",
      review_notes: "INTERNAL_SECRET_REJECTION_REASON",
      created_by: MGR_A,
    };
    const fakePolicy = {
      project_id: PROJ_A,
      client_can_view_gps: false,
      client_can_view_duplicate_flags: false,
      client_can_view_penalties: false,
      allow_manager_self_approval: false,
      phash_hamming_threshold: 8,
      duplicate_check_scope: "project",
      max_resubmissions: 3,
      max_acceptable_gps_accuracy_meters: 25,
      gps_borderline_band_meters: 10,
    };
    const fakeSite = {
      id: "site-1",
      project_id: PROJ_A,
      name: "Sector B",
      address: "Industrial Park",
      notes: "Internal gate code 1234",
      latitude: 33.6844,
      longitude: 73.0479,
      radius_meters: 150,
      timezone: "Asia/Karachi",
      created_by: MGR_A,
    };

    const buildQuery = (table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn(async () => ({
        data: table === "milestones" ? [fakeMilestone] : [],
        error: null,
      })),
      single: vi.fn(async () => ({
        data:
          table === "projects"
            ? { id: PROJ_A, name: "Solar Demo", status: "active" }
            : fakePolicy,
        error: null,
      })),
    });

    const fromSpy = vi.fn((table: string) => buildQuery(table));
    const rpcSpy = vi.fn(async (fn: string) => {
      if (fn === "get_project_sites") {
        return { data: [fakeSite], error: null };
      }
      if (fn === "get_client_project_milestones") {
        return { data: [fakeMilestone], error: null };
      }
      if (fn === "get_client_project_policies") {
        return {
          data: [
            {
              project_id: PROJ_A,
              client_can_view_gps: false,
              client_can_view_duplicate_flags: false,
              client_can_view_penalties: false,
            },
          ],
          error: null,
        };
      }
      if (fn === "get_worker_project_policy") {
        return {
          data: [
            {
              project_id: PROJ_A,
              max_resubmissions: 3,
              max_acceptable_gps_accuracy_meters: 25,
              gps_borderline_band_meters: 10,
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    mockCreateServerSupabaseClient.mockResolvedValue({
      from: fromSpy,
      rpc: rpcSpy,
    });

    // Client request
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: CLIENT_A,
      email: "client@example.com",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValue("client");

    const clientRes = await getProjectRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_A}`),
      { params: Promise.resolve({ projectId: PROJ_A }) }
    );
    expect(clientRes.status).toBe(200);
    expect(fromSpy).not.toHaveBeenCalledWith("milestones");
    expect(fromSpy).not.toHaveBeenCalledWith("project_policies");
    expect(rpcSpy).toHaveBeenCalledWith("get_client_project_milestones", {
      p_project_id: PROJ_A,
    });
    expect(rpcSpy).toHaveBeenCalledWith("get_client_project_policies", {
      p_project_id: PROJ_A,
    });
    const clientJson = await clientRes.json();
    expect(clientJson.data.milestones[0]).not.toHaveProperty("review_notes");
    expect(clientJson.data.milestones[0]).not.toHaveProperty("reviewed_by");
    expect(clientJson.data.milestones[0]).not.toHaveProperty("submission_count");
    expect(clientJson.data.milestones[0].status).toBe("pending");
    expect(clientJson.data.milestones[0].approved_submission_id).toBeNull();
    expect(clientJson.data.milestones[0].reviewed_at).toBeNull();
    expect(clientJson.data.sites[0]).not.toHaveProperty("latitude");
    expect(clientJson.data.sites[0]).not.toHaveProperty("longitude");
    expect(clientJson.data.sites[0]).not.toHaveProperty("notes");
    expect(clientJson.data.policy).not.toHaveProperty("phash_hamming_threshold");
    expect(clientJson.data.policy).not.toHaveProperty("allow_manager_self_approval");

    // Worker request
    fromSpy.mockClear();
    rpcSpy.mockClear();
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: WORKER_A,
      email: "worker@example.com",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValue("worker");
    const workerRes = await getProjectRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_A}`),
      { params: Promise.resolve({ projectId: PROJ_A }) }
    );
    expect(fromSpy).not.toHaveBeenCalledWith("project_policies");
    expect(rpcSpy).toHaveBeenCalledWith("get_worker_project_policy", {
      p_project_id: PROJ_A,
    });
    const workerJson = await workerRes.json();
    expect(workerJson.data.policy).not.toHaveProperty("phash_hamming_threshold");
    expect(workerJson.data.policy).not.toHaveProperty("duplicate_check_scope");
    expect(workerJson.data.policy.max_resubmissions).toBe(3);

    // Non-member request -> 403
    mockVerifyProjectRole.mockResolvedValue(null);
    const blockedRes = await getProjectRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_B}`),
      { params: Promise.resolve({ projectId: PROJ_B }) }
    );
    expect(blockedRes.status).toBe(403);
  });

  it("rate-limits member email lookups, escapes LIKE wildcards, and rejects self re-invite on POST /members", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: MGR_A,
      email: "mgr@audittrail.example",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValue("manager");

    // 1. Rate-limit blocks lookup enumeration with 429
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 30,
      windowSeconds: 600,
    });
    const rlRes = await postMemberRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_A}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "probe@audittrail.example", role: "worker" }),
      }),
      { params: Promise.resolve({ projectId: PROJ_A }) }
    );
    expect(rlRes.status).toBe(429);

    // 2. LIKE wildcards (_, %) are escaped before .ilike()
    const ilikeSpy = vi.fn().mockReturnThis();
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        ilike: ilikeSpy,
        maybeSingle: vi.fn(async () => ({
          data: { id: MGR_A, full_name: "Mgr", email: "mgr@audittrail.example" },
          error: null,
        })),
      })),
    });

    const selfRes = await postMemberRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_A}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a_b@audittrail.example", role: "manager" }),
      }),
      { params: Promise.resolve({ projectId: PROJ_A }) }
    );
    expect(ilikeSpy).toHaveBeenCalledWith("email", "a\\_b@audittrail.example");
    expect(selfRes.status).toBe(400);
    const selfJson = await selfRes.json();
    expect(selfJson.code).toBe("ALREADY_MANAGER");
  });
});
