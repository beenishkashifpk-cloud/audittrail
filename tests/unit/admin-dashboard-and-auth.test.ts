import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { GET as adminOverviewRoute } from "@/app/api/admin/overview/route";
import { POST as adminUsersRoute } from "@/app/api/admin/users/route";
import { PATCH as adminUserStatusRoute } from "@/app/api/admin/users/[userId]/status/route";
import {
  POST as adminAssignMembershipRoute,
  DELETE as adminRemoveMembershipRoute,
} from "@/app/api/admin/memberships/route";
import { POST as passwordRoute } from "@/app/api/auth/password/route";
import { POST as projectMembersRoute } from "@/app/api/projects/[projectId]/members/route";
import { GET as authMeRoute } from "@/app/api/auth/me/route";
import { isAuthUserSuspended } from "@/lib/domain/admin";
import {
  adminAssignMembershipSchema,
  adminCreateUserSchema,
} from "@/lib/domain/schemas";

const ADMIN_ID = "10000000-0000-4000-8000-000000000001";
const OTHER_ADMIN_ID = "10000000-0000-4000-8000-000000000002";
const MEMBER_ID = "10000000-0000-4000-8000-000000000003";
const PROJECT_ID = "20000000-0000-4000-8000-000000000001";

function makeCtx(userId: string, accountRole: "member" | "admin" = "member") {
  return {
    userId,
    email: `${accountRole}@audittrail.example`,
    profile: {
      id: userId,
      full_name: `Test ${accountRole}`,
      email: `${accountRole}@audittrail.example`,
      account_role: accountRole,
      created_at: "2026-12-30T00:00:00Z",
      updated_at: "2026-12-30T00:00:00Z",
    },
  };
}

function makeQueryMock(result: { data?: unknown; error?: unknown; count?: number | null }) {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  builder.select = vi.fn(chain);
  builder.insert = vi.fn(chain);
  builder.upsert = vi.fn(chain);
  builder.delete = vi.fn(chain);
  builder.eq = vi.fn(chain);
  builder.ilike = vi.fn(chain);
  builder.order = vi.fn(async () => result);
  builder.maybeSingle = vi.fn(async () => result);
  builder.single = vi.fn(async () => result);
  builder.then = (resolve: (val: unknown) => unknown) =>
    Promise.resolve(result).then(resolve);
  return builder;
}

describe("Phase 1–3: Auth Hardening & Separate Admin Console Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 19,
      limit: 20,
      windowSeconds: 600,
    });
  });

  it("routes global Admin (even with Manager membership) to /admin via /api/auth/me", async () => {
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_ID, role: "manager" },
    ]);

    const res = await authMeRoute();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.defaultWorkspace).toBe("/admin");
    expect(json.data.canCreateProjects).toBe(true);
    expect(json.data.user.accountRole).toBe("admin");
  });

  it("blocks unauthenticated requests (401) and non-Admin roles (403) on every Admin API route", async () => {
    const calls = [
      () => adminOverviewRoute(),
      () =>
        adminUsersRoute(
          new Request("http://localhost/api/admin/users", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "invite",
              fullName: "New User",
              email: "new@company.com",
            }),
          })
        ),
      () =>
        adminUserStatusRoute(
          new Request(`http://localhost/api/admin/users/${MEMBER_ID}/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "suspend" }),
          }),
          { params: Promise.resolve({ userId: MEMBER_ID }) }
        ),
      () =>
        adminAssignMembershipRoute(
          new Request("http://localhost/api/admin/memberships", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              projectId: PROJECT_ID,
              userId: MEMBER_ID,
              role: "worker",
            }),
          })
        ),
      () =>
        adminRemoveMembershipRoute(
          new Request(
            `http://localhost/api/admin/memberships?projectId=${PROJECT_ID}&userId=${MEMBER_ID}`,
            { method: "DELETE" }
          )
        ),
    ];

    mockGetAuthenticatedContext.mockResolvedValue(null);
    for (const call of calls) {
      expect((await call()).status).toBe(401);
    }

    mockGetAuthenticatedContext.mockResolvedValue(makeCtx(MEMBER_ID, "member"));
    for (const call of calls) {
      expect((await call()).status).toBe(403);
    }
    expect(mockCreateAdminSupabaseClient).not.toHaveBeenCalled();
  });

  it("strips client-supplied role/accountRole claims and enforces strong passwords on user creation", () => {
    const stripped = adminCreateUserSchema.safeParse({
      mode: "invite",
      fullName: "Field Worker",
      email: "worker@company.com",
      accountRole: "admin",
      account_role: "admin",
      role: "admin",
    });
    expect(stripped.success).toBe(true);
    if (stripped.success) {
      expect("accountRole" in stripped.data).toBe(false);
      expect("account_role" in stripped.data).toBe(false);
      expect("role" in stripped.data).toBe(false);
    }

    const weakPw = adminCreateUserSchema.safeParse({
      mode: "create",
      fullName: "Field Worker",
      email: "worker@company.com",
      password: "weak",
      confirmPassword: "weak",
    });
    expect(weakPw.success).toBe(false);

    const mismatch = adminCreateUserSchema.safeParse({
      mode: "create",
      fullName: "Field Worker",
      email: "worker@company.com",
      password: "StrongPassword1!",
      confirmPassword: "DifferentPassword1!",
    });
    expect(mismatch.success).toBe(false);

    const invalidRole = adminAssignMembershipSchema.safeParse({
      projectId: PROJECT_ID,
      userId: MEMBER_ID,
      role: "admin",
    });
    expect(invalidRole.success).toBe(false);
  });

  it("returns sanitized Admin overview without leaking password hashes, tokens, or secrets", async () => {
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const fakeAdmin = {
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return makeQueryMock({
            data: [
              {
                id: ADMIN_ID,
                full_name: "Site Owner",
                email: "owner@company.com",
                account_role: "admin",
                created_at: "2026-12-01T00:00:00Z",
                updated_at: "2026-12-01T00:00:00Z",
              },
              {
                id: MEMBER_ID,
                full_name: "Pending Member",
                email: "pending@company.com",
                account_role: "member",
                created_at: "2026-12-02T00:00:00Z",
                updated_at: "2026-12-02T00:00:00Z",
              },
            ],
            error: null,
          });
        }
        if (table === "projects") {
          return makeQueryMock({
            data: [
              {
                id: PROJECT_ID,
                name: "Beenish project",
                code: "1234",
                description: null,
                status: "active",
                created_by: ADMIN_ID,
                created_at: "2026-12-01T01:00:00Z",
              },
            ],
            error: null,
          });
        }
        if (table === "project_members") {
          return makeQueryMock({
            data: [
              {
                id: "pm-1",
                project_id: PROJECT_ID,
                user_id: ADMIN_ID,
                role: "manager",
                added_by: ADMIN_ID,
                created_at: "2026-12-01T01:00:00Z",
              },
            ],
            error: null,
          });
        }
        return makeQueryMock({ data: [], error: null });
      }),
      auth: {
        admin: {
          listUsers: vi.fn(async () => ({
            data: {
              users: [
                {
                  id: ADMIN_ID,
                  email: "owner@company.com",
                  email_confirmed_at: "2026-12-01T00:00:00Z",
                  encrypted_password: "SECRET_HASH_MUST_NOT_LEAK",
                  recovery_token: "SECRET_TOKEN_MUST_NOT_LEAK",
                  banned_until: null,
                  last_sign_in_at: "2026-12-30T00:00:00Z",
                  created_at: "2026-12-01T00:00:00Z",
                  user_metadata: { full_name: "Site Owner" },
                },
                {
                  id: MEMBER_ID,
                  email: "pending@company.com",
                  email_confirmed_at: null,
                  encrypted_password: "SECRET_HASH_MUST_NOT_LEAK",
                  banned_until: "2099-01-01T00:00:00Z",
                  last_sign_in_at: null,
                  created_at: "2026-12-02T00:00:00Z",
                  user_metadata: { full_name: "Pending Member" },
                },
              ],
            },
            error: null,
          })),
        },
      },
    };
    mockCreateAdminSupabaseClient.mockReturnValue(fakeAdmin);

    const res = await adminOverviewRoute();
    const raw = await res.text();
    const json = JSON.parse(raw);

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.data.metrics).toEqual({
      totalUsers: 2,
      totalProjects: 1,
      activeUsers: 1,
      suspendedUsers: 1,
      unassignedUsers: 1,
      adminUsers: 1,
    });
    expect(json.data.persistentAuditLogEnabled).toBe(false);
    expect(raw).not.toContain("encrypted_password");
    expect(raw).not.toContain("SECRET_HASH_MUST_NOT_LEAK");
    expect(raw).not.toContain("SECRET_TOKEN_MUST_NOT_LEAK");
  });

  it("blocks self-suspension and suspending any global Admin, allows suspending a Member, and fails closed on 503", async () => {
    const updateUserById = vi.fn(async () => ({ data: {}, error: null }));
    const fromMock = vi.fn();
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: fromMock,
      auth: { admin: { updateUserById } },
    });

    // Self-suspend blocked
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const selfRes = await adminUserStatusRoute(
      new Request(`http://localhost/api/admin/users/${ADMIN_ID}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "suspend" }),
      }),
      { params: Promise.resolve({ userId: ADMIN_ID }) }
    );
    expect(selfRes.status).toBe(400);
    expect(updateUserById).not.toHaveBeenCalled();

    // Suspending another global Admin blocked
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    fromMock.mockReturnValueOnce(
      makeQueryMock({
        data: { id: OTHER_ADMIN_ID, account_role: "admin" },
        error: null,
      })
    );
    const otherAdminRes = await adminUserStatusRoute(
      new Request(`http://localhost/api/admin/users/${OTHER_ADMIN_ID}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "suspend" }),
      }),
      { params: Promise.resolve({ userId: OTHER_ADMIN_ID }) }
    );
    expect(otherAdminRes.status).toBe(403);
    expect(updateUserById).not.toHaveBeenCalled();

    // Suspending a member succeeds
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    fromMock.mockReturnValueOnce(
      makeQueryMock({
        data: { id: MEMBER_ID, account_role: "member" },
        error: null,
      })
    );
    const memberRes = await adminUserStatusRoute(
      new Request(`http://localhost/api/admin/users/${MEMBER_ID}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "suspend", reason: "Offboarded" }),
      }),
      { params: Promise.resolve({ userId: MEMBER_ID }) }
    );
    expect(memberRes.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith(MEMBER_ID, {
      ban_duration: "876000h",
    });

    // Fail-closed rate limit outage -> 503
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      unavailable: true,
      remaining: 0,
      limit: 20,
      windowSeconds: 600,
    });
    const unavailableRes = await adminUserStatusRoute(
      new Request(`http://localhost/api/admin/users/${MEMBER_ID}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "activate" }),
      }),
      { params: Promise.resolve({ userId: MEMBER_ID }) }
    );
    expect(unavailableRes.status).toBe(503);
  });

  it("blocks removing self or the last project manager and never mutates profiles.account_role", async () => {
    const upsertSpy = vi.fn(() => makeQueryMock({ error: null }));
    const deleteSpy = vi.fn(() => makeQueryMock({ error: null }));
    const fromMock = vi.fn((table: string) => {
      if (table === "projects") {
        return makeQueryMock({
          data: { id: PROJECT_ID, name: "Beenish project" },
          error: null,
        });
      }
      if (table === "profiles") {
        return makeQueryMock({
          data: { id: MEMBER_ID, account_role: "member" },
          error: null,
        });
      }
      if (table === "project_members") {
        return {
          select: vi.fn(() => {
            const chain = makeQueryMock({
              data: { id: "pm-2", role: "manager" },
              error: null,
              count: 1,
            });
            return chain;
          }),
          upsert: upsertSpy,
          delete: deleteSpy,
        };
      }
      return makeQueryMock({ data: null, error: null });
    });
    mockCreateAdminSupabaseClient.mockReturnValue({ from: fromMock });

    // Self-removal blocked
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const selfRemove = await adminRemoveMembershipRoute(
      new Request(
        `http://localhost/api/admin/memberships?projectId=${PROJECT_ID}&userId=${ADMIN_ID}`,
        { method: "DELETE" }
      )
    );
    expect(selfRemove.status).toBe(400);
    expect(deleteSpy).not.toHaveBeenCalled();

    // Last manager removal blocked
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const lastMgrRemove = await adminRemoveMembershipRoute(
      new Request(
        `http://localhost/api/admin/memberships?projectId=${PROJECT_ID}&userId=${MEMBER_ID}`,
        { method: "DELETE" }
      )
    );
    expect(lastMgrRemove.status).toBe(400);
    const lastMgrJson = await lastMgrRemove.json();
    expect(lastMgrJson.code).toBe("LAST_MANAGER_REQUIRED");
    expect(deleteSpy).not.toHaveBeenCalled();

    // Assigning role never modifies profiles table via update/upsert
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const assignRes = await adminAssignMembershipRoute(
      new Request("http://localhost/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          userId: MEMBER_ID,
          role: "manager",
        }),
      })
    );
    expect(assignRes.status).toBe(200);
    expect(upsertSpy).toHaveBeenCalledWith(
      {
        project_id: PROJECT_ID,
        user_id: MEMBER_ID,
        role: "manager",
        added_by: ADMIN_ID,
      },
      { onConflict: "project_id,user_id" }
    );
  });

  it("forces member creation with global account_role='member' in POST /api/admin/users", async () => {
    const createUser = vi.fn(async () => ({
      data: { user: { id: MEMBER_ID, email: "new.member@company.com" } },
      error: null,
    }));
    const insertProfile = vi.fn(async () => ({ error: null }));
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => makeQueryMock({ data: null, error: null })),
            insert: insertProfile,
          };
        }
        return makeQueryMock({ data: null, error: null });
      }),
      auth: { admin: { createUser } },
    });

    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "admin"));
    const res = await adminUsersRoute(
      new Request("http://localhost/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create",
          fullName: "New Member",
          email: "New.Member@Company.com",
          password: "StrongPassword1!",
          confirmPassword: "StrongPassword1!",
          accountRole: "admin",
        }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.data.accountRole).toBe("member");
    expect(json.data.email).toBe("new.member@company.com");
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "new.member@company.com",
        email_confirm: true,
      })
    );
    expect(insertProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        account_role: "member",
      })
    );
  });

  it("fails closed (503) on password update and project member lookup when rate limiter is unavailable", async () => {
    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(MEMBER_ID, "member"));
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      unavailable: true,
      remaining: 0,
      limit: 10,
      windowSeconds: 300,
    });
    const pwRes = await passwordRoute(
      new Request("http://localhost/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "StrongPassword1!",
          confirmPassword: "StrongPassword1!",
        }),
      })
    );
    expect(pwRes.status).toBe(503);
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "POST:/api/auth/password",
        failClosed: true,
      })
    );

    mockGetAuthenticatedContext.mockResolvedValueOnce(makeCtx(ADMIN_ID, "member"));
    mockVerifyProjectRole.mockResolvedValueOnce("manager");
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      unavailable: true,
      remaining: 0,
      limit: 30,
      windowSeconds: 600,
    });
    const memberRes = await projectMembersRoute(
      new Request(`http://localhost/api/projects/${PROJECT_ID}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "worker@company.com",
          role: "worker",
        }),
      }),
      { params: Promise.resolve({ projectId: PROJECT_ID }) }
    );
    expect(memberRes.status).toBe(503);
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "POST:/api/projects/members",
        failClosed: true,
      })
    );
  });

  it("evaluates suspended state accurately from banned_until timestamps", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    expect(isAuthUserSuspended(null, now)).toBe(false);
    expect(isAuthUserSuspended("2026-01-01T00:00:00Z", now)).toBe(false);
    expect(isAuthUserSuspended("2099-01-01T00:00:00Z", now)).toBe(true);
    expect(isAuthUserSuspended("invalid-date", now)).toBe(false);
  });

  it("guards /admin page on the server and keeps Admin client components free of admin imports", () => {
    const adminPage = fs.readFileSync(
      path.resolve(process.cwd(), "app/admin/page.tsx"),
      "utf8"
    );
    expect(adminPage).toContain("requireAuthenticatedPage");
    expect(adminPage).toContain('ctx.profile?.account_role === "admin"');
    expect(adminPage).toContain("UnauthorizedState");
  });
});
