import "server-only";

import {
  isAuthUserSuspended,
  type AdminActivityRecord,
  type AdminDashboardData,
  type AdminProjectMemberRecord,
  type AdminProjectRecord,
  type AdminUserRecord,
} from "@/lib/domain/admin";
import type { AccountRole, ProjectRole, ProjectStatus } from "@/lib/domain/types";
import { getPublicEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface AdminMutationFailure {
  ok: false;
  status: number;
  code: string;
  message: string;
}

export interface AdminMutationSuccess<T> {
  ok: true;
  data: T;
  status?: number;
}

export type AdminMutationResult<T> =
  | AdminMutationSuccess<T>
  | AdminMutationFailure;

const ROLE_ORDER: Record<ProjectRole, number> = {
  manager: 0,
  worker: 1,
  client: 2,
};

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function logAdminAudit(event: {
  actorId: string;
  action:
    | "user.created"
    | "user.invited"
    | "user.suspended"
    | "user.activated"
    | "membership.assigned"
    | "membership.removed";
  targetType: "user" | "membership";
  targetId: string;
  metadata?: Record<string, string | number | boolean | null>;
}): void {
  // Structured server log for Admin action traceability.
  // Never include passwords, tokens, keys, or raw database rows.
  console.info(
    JSON.stringify({
      scope: "admin-audit",
      timestamp: new Date().toISOString(),
      actorId: event.actorId,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      ...(event.metadata ? { metadata: event.metadata } : {}),
    })
  );
}

interface AuthUserSummary {
  id: string;
  email: string;
  emailConfirmed: boolean;
  bannedUntil: string | null;
  lastSignInAt: string | null;
  createdAt: string | null;
  fullNameMeta: string | null;
}

async function listAllAuthUsersBounded(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  warnings: string[]
): Promise<Map<string, AuthUserSummary>> {
  const map = new Map<string, AuthUserSummary>();
  const perPage = 200;
  const maxPages = 5;

  for (let page = 1; page <= maxPages; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      console.error("[admin:AUTH_LIST_USERS_FAILED]", {
        page,
        status: (error as { status?: unknown }).status ?? null,
        code: (error as { code?: unknown }).code ?? null,
      });
      warnings.push(
        "Auth status details (confirmed/suspended state) could not be loaded completely. Refresh to retry."
      );
      break;
    }

    const users = data?.users ?? [];
    for (const u of users) {
      const metaFullName =
        typeof u.user_metadata?.full_name === "string"
          ? u.user_metadata.full_name.trim()
          : null;
      map.set(u.id, {
        id: u.id,
        email: u.email ?? "",
        emailConfirmed: Boolean(u.email_confirmed_at),
        bannedUntil:
          typeof (u as { banned_until?: unknown }).banned_until === "string"
            ? (u as { banned_until: string }).banned_until
            : null,
        lastSignInAt: u.last_sign_in_at ?? null,
        createdAt: u.created_at ?? null,
        fullNameMeta: metaFullName || null,
      });
    }

    if (users.length < perPage) {
      break;
    }
    if (page === maxPages) {
      warnings.push(
        "Showing the first 1,000 Auth accounts. Pagination is recommended when user count exceeds 1,000."
      );
    }
  }

  return map;
}

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const admin = createAdminSupabaseClient();
  const warnings: string[] = [];

  const [profilesRes, projectsRes, membersRes, sitesRes, milestonesRes, authUsersMap] =
    await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, email, account_role, created_at, updated_at")
        .order("created_at", { ascending: false }),
      admin
        .from("projects")
        .select("id, name, code, description, status, created_by, created_at")
        .order("created_at", { ascending: false }),
      admin
        .from("project_members")
        .select("id, project_id, user_id, role, added_by, created_at")
        .order("created_at", { ascending: false }),
      admin.from("sites").select("id, project_id"),
      admin.from("milestones").select("id, project_id"),
      listAllAuthUsersBounded(admin, warnings),
    ]);

  if (profilesRes.error) {
    console.error("[admin:PROFILES_LOAD_FAILED]", profilesRes.error.message);
    warnings.push("Some profile records could not be loaded.");
  }
  if (projectsRes.error) {
    console.error("[admin:PROJECTS_LOAD_FAILED]", projectsRes.error.message);
    warnings.push("Some project records could not be loaded.");
  }
  if (membersRes.error) {
    console.error("[admin:MEMBERS_LOAD_FAILED]", membersRes.error.message);
    warnings.push("Some project membership records could not be loaded.");
  }

  const profiles = (profilesRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    email: string;
    account_role: AccountRole;
    created_at: string;
    updated_at: string;
  }>;
  const projectsRaw = (projectsRes.data ?? []) as Array<{
    id: string;
    name: string;
    code: string | null;
    description: string | null;
    status: ProjectStatus;
    created_by: string;
    created_at: string;
  }>;
  const membersRaw = (membersRes.data ?? []) as Array<{
    id: string;
    project_id: string;
    user_id: string;
    role: ProjectRole;
    added_by: string | null;
    created_at: string;
  }>;

  const projectNameById = new Map(projectsRaw.map((p) => [p.id, p.name]));
  const profileById = new Map(profiles.map((p) => [p.id, p]));

  const siteCountByProject = new Map<string, number>();
  for (const s of sitesRes.data ?? []) {
    const pid = s.project_id as string;
    siteCountByProject.set(pid, (siteCountByProject.get(pid) ?? 0) + 1);
  }

  const milestoneCountByProject = new Map<string, number>();
  for (const m of milestonesRes.data ?? []) {
    const pid = m.project_id as string;
    milestoneCountByProject.set(pid, (milestoneCountByProject.get(pid) ?? 0) + 1);
  }

  const membershipsByUser = new Map<string, AdminUserRecord["memberships"]>();
  const membersByProject = new Map<string, AdminProjectMemberRecord[]>();

  for (const m of membersRaw) {
    const projectName = projectNameById.get(m.project_id) ?? "Project";
    const listForUser = membershipsByUser.get(m.user_id) ?? [];
    listForUser.push({
      projectId: m.project_id,
      projectName,
      role: m.role,
    });
    membershipsByUser.set(m.user_id, listForUser);

    const prof = profileById.get(m.user_id);
    const authUser = authUsersMap.get(m.user_id);
    const listForProject = membersByProject.get(m.project_id) ?? [];
    listForProject.push({
      userId: m.user_id,
      fullName:
        prof?.full_name ??
        authUser?.fullNameMeta ??
        (authUser?.email ? authUser.email.split("@")[0] : "User"),
      email: prof?.email ?? authUser?.email ?? "",
      accountRole: prof?.account_role ?? "member",
      role: m.role,
      createdAt: m.created_at,
    });
    membersByProject.set(m.project_id, listForProject);
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const users: AdminUserRecord[] = profiles.map((p) => {
    const authUser = authUsersMap.get(p.id);
    const bannedUntil = authUser?.bannedUntil ?? null;
    return {
      id: p.id,
      email: p.email,
      fullName: p.full_name,
      accountRole: p.account_role === "admin" ? "admin" : "member",
      emailConfirmed: authUser?.emailConfirmed ?? false,
      isSuspended: isAuthUserSuspended(bannedUntil, nowMs),
      bannedUntil,
      lastSignInAt: authUser?.lastSignInAt ?? null,
      createdAt: p.created_at,
      memberships: (membershipsByUser.get(p.id) ?? []).sort((a, b) =>
        a.projectName.localeCompare(b.projectName)
      ),
    };
  });

  // Include any Auth user whose profile row wasn't created yet (fail-safe visibility)
  for (const [authId, authUser] of authUsersMap.entries()) {
    if (!profileById.has(authId)) {
      users.push({
        id: authId,
        email: authUser.email,
        fullName:
          authUser.fullNameMeta ??
          (authUser.email ? authUser.email.split("@")[0] : "New Account"),
        accountRole: "member",
        emailConfirmed: authUser.emailConfirmed,
        isSuspended: isAuthUserSuspended(authUser.bannedUntil, nowMs),
        bannedUntil: authUser.bannedUntil,
        lastSignInAt: authUser.lastSignInAt,
        createdAt: authUser.createdAt ?? nowIso,
        memberships: [],
      });
    }
  }

  users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const projects: AdminProjectRecord[] = projectsRaw.map((p) => {
    const members = (membersByProject.get(p.id) ?? []).sort((a, b) => {
      const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
      if (roleDiff !== 0) return roleDiff;
      return a.fullName.localeCompare(b.fullName);
    });
    return {
      id: p.id,
      name: p.name,
      code: p.code,
      description: p.description,
      status: p.status,
      createdBy: p.created_by,
      createdAt: p.created_at,
      siteCount: siteCountByProject.get(p.id) ?? 0,
      milestoneCount: milestoneCountByProject.get(p.id) ?? 0,
      memberCount: members.length,
      members,
    };
  });

  const activityItems: AdminActivityRecord[] = [];
  for (const p of profiles.slice(0, 12)) {
    activityItems.push({
      id: `profile:${p.id}`,
      kind: "user_registered",
      summary: `${p.full_name} registered (${p.account_role === "admin" ? "Admin" : "Member"}).`,
      actorLabel: p.email,
      timestamp: p.created_at,
    });
  }
  for (const proj of projectsRaw.slice(0, 12)) {
    const creator = profileById.get(proj.created_by);
    activityItems.push({
      id: `project:${proj.id}`,
      kind: "project_created",
      summary: `Project "${proj.name}" created (${proj.status}).`,
      actorLabel: creator?.full_name ?? "Project Manager",
      timestamp: proj.created_at,
    });
  }
  for (const m of membersRaw.slice(0, 15)) {
    const target = profileById.get(m.user_id);
    const actor = m.added_by ? profileById.get(m.added_by) : null;
    const projectName = projectNameById.get(m.project_id) ?? "Project";
    activityItems.push({
      id: `member:${m.id}`,
      kind: "member_assigned",
      summary: `${target?.full_name ?? "User"} assigned as ${m.role[0].toUpperCase() + m.role.slice(1)} on "${projectName}".`,
      actorLabel: actor?.full_name ?? "Authorized Manager",
      timestamp: m.created_at,
    });
  }

  activityItems.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const metrics = {
    totalUsers: users.length,
    totalProjects: projects.length,
    activeUsers: users.filter((u) => !u.isSuspended).length,
    suspendedUsers: users.filter((u) => u.isSuspended).length,
    unassignedUsers: users.filter(
      (u) => u.memberships.length === 0 && u.accountRole !== "admin"
    ).length,
    adminUsers: users.filter((u) => u.accountRole === "admin").length,
  };

  return {
    metrics,
    users,
    projects,
    recentActivity: activityItems.slice(0, 25),
    persistentAuditLogEnabled: false,
    warnings,
    generatedAt: nowIso,
  };
}

export async function createOrInviteUserByAdmin(
  actorId: string,
  input: {
    mode: "create" | "invite";
    fullName: string;
    email: string;
    password?: string;
    emailConfirmed?: boolean;
  }
): Promise<AdminMutationResult<{ userId: string; email: string; mode: "create" | "invite"; accountRole: "member" }>> {
  const rl = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/admin/users",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rl.allowed) {
    if (rl.unavailable) {
      return {
        ok: false,
        status: 503,
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "User provisioning is temporarily unavailable. Please try again shortly.",
      };
    }
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many user provisioning requests. Wait a moment before retrying.",
    };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const normalizedName = input.fullName.trim();
  const admin = createAdminSupabaseClient();

  const { data: existingProfile, error: existingErr } = await admin
    .from("profiles")
    .select("id")
    .ilike("email", escapeLikePattern(normalizedEmail))
    .maybeSingle();

  if (existingErr) {
    console.error("[admin:USER_LOOKUP_FAILED]", existingErr.message);
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Unable to verify existing accounts right now.",
    };
  }

  if (existingProfile) {
    return {
      ok: false,
      status: 409,
      code: "USER_ALREADY_EXISTS",
      message: "An account with this email address already exists.",
    };
  }

  let createdUserId: string | null = null;

  if (input.mode === "create") {
    const { data, error } = await admin.auth.admin.createUser({
      email: normalizedEmail,
      password: input.password ?? "",
      email_confirm: input.emailConfirmed ?? true,
      user_metadata: {
        full_name: normalizedName,
      },
    });
    if (error || !data?.user) {
      const code =
        typeof (error as { code?: unknown } | null)?.code === "string"
          ? (error as { code: string }).code
          : "";
      const msg = error?.message?.toLowerCase() ?? "";
      if (
        code === "email_exists" ||
        code === "user_already_exists" ||
        msg.includes("already registered") ||
        msg.includes("already exists")
      ) {
        return {
          ok: false,
          status: 409,
          code: "USER_ALREADY_EXISTS",
          message: "An account with this email address already exists.",
        };
      }
      console.error("[admin:USER_CREATE_FAILED]", { code, status: (error as { status?: unknown } | null)?.status ?? null });
      return {
        ok: false,
        status: 400,
        code: "USER_CREATE_FAILED",
        message: "Unable to create this user account right now. Check the email and password policy.",
      };
    }
    createdUserId = data.user.id;
  } else {
    const baseUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
    const { data, error } = await admin.auth.admin.inviteUserByEmail(
      normalizedEmail,
      {
        data: { full_name: normalizedName },
        redirectTo: `${baseUrl}/auth/callback`,
      }
    );
    if (error || !data?.user) {
      const code =
        typeof (error as { code?: unknown } | null)?.code === "string"
          ? (error as { code: string }).code
          : "";
      const msg = error?.message?.toLowerCase() ?? "";
      if (
        code === "email_exists" ||
        code === "user_already_exists" ||
        msg.includes("already registered") ||
        msg.includes("already exists")
      ) {
        return {
          ok: false,
          status: 409,
          code: "USER_ALREADY_EXISTS",
          message: "An account with this email address already exists.",
        };
      }
      console.error("[admin:USER_INVITE_FAILED]", { code, status: (error as { status?: unknown } | null)?.status ?? null });
      return {
        ok: false,
        status: 400,
        code: "USER_INVITE_FAILED",
        message:
          "Unable to send an invitation email right now. Verify Custom SMTP is configured in Supabase Auth.",
      };
    }
    createdUserId = data.user.id;
  }

  // SECURITY: Ensure the profile exists strictly with global account_role = 'member'.
  // Never overwrite an existing profile's account_role.
  const { data: createdProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("id", createdUserId)
    .maybeSingle();

  if (!createdProfile) {
    const { error: insertErr } = await admin.from("profiles").insert({
      id: createdUserId,
      full_name: normalizedName,
      email: normalizedEmail,
      account_role: "member",
    });
    if (insertErr) {
      console.error("[admin:PROFILE_FALLBACK_INSERT_FAILED]", insertErr.message);
    }
  }

  logAdminAudit({
    actorId,
    action: input.mode === "create" ? "user.created" : "user.invited",
    targetType: "user",
    targetId: createdUserId,
    metadata: {
      mode: input.mode,
      accountRole: "member",
      emailConfirmed: input.mode === "create" ? Boolean(input.emailConfirmed ?? true) : false,
    },
  });

  return {
    ok: true,
    status: 201,
    data: {
      userId: createdUserId,
      email: normalizedEmail,
      mode: input.mode,
      accountRole: "member",
    },
  };
}

export async function setUserAccountStatusByAdmin(
  actorId: string,
  targetUserId: string,
  action: "suspend" | "activate",
  reason?: string
): Promise<AdminMutationResult<{ userId: string; isSuspended: boolean }>> {
  const rl = await checkRateLimit({
    actorKey: actorId,
    endpoint: "PATCH:/api/admin/users/status",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rl.allowed) {
    if (rl.unavailable) {
      return {
        ok: false,
        status: 503,
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Account status updates are temporarily unavailable. Please try again shortly.",
      };
    }
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many account status updates. Wait a moment before retrying.",
    };
  }

  if (targetUserId === actorId && action === "suspend") {
    return {
      ok: false,
      status: 400,
      code: "CANNOT_SUSPEND_SELF",
      message: "You cannot suspend your own Admin account.",
    };
  }

  const admin = createAdminSupabaseClient();
  const { data: targetProfile, error: lookupErr } = await admin
    .from("profiles")
    .select("id, account_role")
    .eq("id", targetUserId)
    .maybeSingle();

  if (lookupErr) {
    console.error("[admin:STATUS_PROFILE_LOOKUP_FAILED]", lookupErr.message);
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Unable to verify target account right now.",
    };
  }

  if (!targetProfile) {
    return {
      ok: false,
      status: 404,
      code: "USER_NOT_FOUND",
      message: "The specified user account was not found.",
    };
  }

  if (targetProfile.account_role === "admin" && action === "suspend") {
    return {
      ok: false,
      status: 403,
      code: "CANNOT_SUSPEND_ADMIN",
      message:
        "Global Admin accounts are protected and cannot be suspended from the Admin Console.",
    };
  }

  const banDuration = action === "suspend" ? "876000h" : "none";
  const { error: updateErr } = await admin.auth.admin.updateUserById(
    targetUserId,
    { ban_duration: banDuration }
  );

  if (updateErr) {
    console.error("[admin:STATUS_UPDATE_FAILED]", {
      action,
      status: (updateErr as { status?: unknown }).status ?? null,
    });
    return {
      ok: false,
      status: 500,
      code: "STATUS_UPDATE_FAILED",
      message: "Unable to update account status right now.",
    };
  }

  logAdminAudit({
    actorId,
    action: action === "suspend" ? "user.suspended" : "user.activated",
    targetType: "user",
    targetId: targetUserId,
    metadata: {
      reasonProvided: Boolean(reason && reason.trim().length > 0),
    },
  });

  return {
    ok: true,
    data: {
      userId: targetUserId,
      isSuspended: action === "suspend",
    },
  };
}

export async function assignProjectMembershipByAdmin(
  actorId: string,
  input: {
    projectId: string;
    userId: string;
    role: ProjectRole;
  }
): Promise<AdminMutationResult<{ projectId: string; userId: string; role: ProjectRole }>> {
  const rl = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/admin/memberships",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rl.allowed) {
    if (rl.unavailable) {
      return {
        ok: false,
        status: 503,
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Membership updates are temporarily unavailable. Please try again shortly.",
      };
    }
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many membership updates. Wait a moment before retrying.",
    };
  }

  const admin = createAdminSupabaseClient();

  const [projectRes, profileRes, existingRes] = await Promise.all([
    admin.from("projects").select("id, name").eq("id", input.projectId).maybeSingle(),
    admin.from("profiles").select("id, account_role").eq("id", input.userId).maybeSingle(),
    admin
      .from("project_members")
      .select("id, role")
      .eq("project_id", input.projectId)
      .eq("user_id", input.userId)
      .maybeSingle(),
  ]);

  if (projectRes.error || profileRes.error || existingRes.error) {
    console.error("[admin:MEMBERSHIP_LOOKUP_FAILED]", {
      projectErr: Boolean(projectRes.error),
      profileErr: Boolean(profileRes.error),
      existingErr: Boolean(existingRes.error),
    });
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Unable to validate project or user right now.",
    };
  }

  if (!projectRes.data) {
    return {
      ok: false,
      status: 404,
      code: "PROJECT_NOT_FOUND",
      message: "The selected project was not found.",
    };
  }
  if (!profileRes.data) {
    return {
      ok: false,
      status: 404,
      code: "USER_NOT_FOUND",
      message: "The selected user account was not found.",
    };
  }

  if (
    input.userId === actorId &&
    existingRes.data?.role === "manager" &&
    input.role !== "manager"
  ) {
    return {
      ok: false,
      status: 400,
      code: "CANNOT_DEMOTE_SELF",
      message: "You cannot demote yourself from the project Manager role.",
    };
  }

  if (existingRes.data?.role === "manager" && input.role !== "manager") {
    const { count, error: countErr } = await admin
      .from("project_members")
      .select("*", { count: "exact", head: true })
      .eq("project_id", input.projectId)
      .eq("role", "manager");

    if (countErr) {
      return {
        ok: false,
        status: 500,
        code: "LOOKUP_FAILED",
        message: "Unable to check remaining project managers right now.",
      };
    }

    if ((count ?? 0) <= 1) {
      return {
        ok: false,
        status: 400,
        code: "LAST_MANAGER_REQUIRED",
        message:
          "Assign another project Manager before changing the last Manager's role on this project.",
      };
    }
  }

  // SECURITY: Strictly upserts project_members only; NEVER modifies profiles.account_role.
  const { error: upsertErr } = await admin.from("project_members").upsert(
    {
      project_id: input.projectId,
      user_id: input.userId,
      role: input.role,
      added_by: actorId,
    },
    { onConflict: "project_id,user_id" }
  );

  if (upsertErr) {
    console.error("[admin:MEMBERSHIP_ASSIGN_FAILED]", upsertErr.message);
    return {
      ok: false,
      status: 400,
      code: "MEMBERSHIP_ASSIGN_FAILED",
      message: "Unable to assign this project role right now.",
    };
  }

  logAdminAudit({
    actorId,
    action: "membership.assigned",
    targetType: "membership",
    targetId: `${input.projectId}:${input.userId}`,
    metadata: {
      projectId: input.projectId,
      userId: input.userId,
      role: input.role,
    },
  });

  return {
    ok: true,
    data: {
      projectId: input.projectId,
      userId: input.userId,
      role: input.role,
    },
  };
}

export async function removeProjectMembershipByAdmin(
  actorId: string,
  input: {
    projectId: string;
    userId: string;
  }
): Promise<AdminMutationResult<{ projectId: string; removedUserId: string }>> {
  const rl = await checkRateLimit({
    actorKey: actorId,
    endpoint: "DELETE:/api/admin/memberships",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rl.allowed) {
    if (rl.unavailable) {
      return {
        ok: false,
        status: 503,
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Membership updates are temporarily unavailable. Please try again shortly.",
      };
    }
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many membership updates. Wait a moment before retrying.",
    };
  }

  if (input.userId === actorId) {
    return {
      ok: false,
      status: 400,
      code: "CANNOT_REMOVE_SELF",
      message: "You cannot remove your own membership from a project.",
    };
  }

  const admin = createAdminSupabaseClient();
  const { data: existing, error: lookupErr } = await admin
    .from("project_members")
    .select("id, role")
    .eq("project_id", input.projectId)
    .eq("user_id", input.userId)
    .maybeSingle();

  if (lookupErr) {
    console.error("[admin:MEMBERSHIP_REMOVE_LOOKUP_FAILED]", lookupErr.message);
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Unable to verify membership right now.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "MEMBERSHIP_NOT_FOUND",
      message: "That user is not assigned to this project.",
    };
  }

  if (existing.role === "manager") {
    const { count, error: countErr } = await admin
      .from("project_members")
      .select("*", { count: "exact", head: true })
      .eq("project_id", input.projectId)
      .eq("role", "manager");

    if (countErr) {
      return {
        ok: false,
        status: 500,
        code: "LOOKUP_FAILED",
        message: "Unable to check remaining project managers right now.",
      };
    }

    if ((count ?? 0) <= 1) {
      return {
        ok: false,
        status: 400,
        code: "LAST_MANAGER_REQUIRED",
        message:
          "Assign another project Manager before removing the last Manager from this project.",
      };
    }
  }

  const { error: deleteErr } = await admin
    .from("project_members")
    .delete()
    .eq("project_id", input.projectId)
    .eq("user_id", input.userId);

  if (deleteErr) {
    console.error("[admin:MEMBERSHIP_REMOVE_FAILED]", deleteErr.message);
    return {
      ok: false,
      status: 400,
      code: "MEMBERSHIP_REMOVE_FAILED",
      message: "Unable to remove this project member right now.",
    };
  }

  logAdminAudit({
    actorId,
    action: "membership.removed",
    targetType: "membership",
    targetId: `${input.projectId}:${input.userId}`,
    metadata: {
      projectId: input.projectId,
      userId: input.userId,
      previousRole: existing.role,
    },
  });

  return {
    ok: true,
    data: {
      projectId: input.projectId,
      removedUserId: input.userId,
    },
  };
}
