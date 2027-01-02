import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Profile, ProjectRole } from "@/lib/domain/types";

export const getRequestSupabaseClient = cache(async () =>
  createServerSupabaseClient()
);

export interface AuthenticatedContext {
  userId: string;
  email: string;
  profile: Profile | null;
}

export interface ProjectMembershipSummary {
  project_id: string;
  role: ProjectRole;
}

/**
 * Verifies the user's JWT directly with Supabase Auth (never trusts unverified cookies alone).
 * Wrapped in React cache() to deduplicate repeated calls within a single request.
 */
export const getAuthenticatedContext = cache(
  async (): Promise<AuthenticatedContext | null> => {
    const supabase = await getRequestSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user || !user.email) {
      return null;
    }

    const [profileRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, email, account_role, created_at, updated_at")
        .eq("id", user.id)
        .maybeSingle(),
      // Warm per-request memberships cache in parallel with profile fetch to remove a serial WAN round-trip.
      getUserProjectMemberships(user.id),
    ]);

    return {
      userId: user.id,
      email: user.email,
      profile: (profileRes.data as Profile | null) ?? null,
    };
  }
);

export async function requireAuthenticatedPage(): Promise<AuthenticatedContext> {
  // Defer authenticated SSR rendering to real requests so Supabase SSR's internal
  // session load never calls Date.now() during Next.js 16 Cache Components prerendering.
  await connection();
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}

export const getUserProjectMemberships = cache(
  async (userId: string): Promise<ProjectMembershipSummary[]> => {
    const supabase = await getRequestSupabaseClient();
    const { data, error } = await supabase
      .from("project_members")
      .select("project_id, role")
      .eq("user_id", userId);

    if (error || !data) {
      return [];
    }

    return data as ProjectMembershipSummary[];
  }
);

export async function verifyProjectRole(
  projectId: string,
  userId: string,
  allowedRoles: ProjectRole[]
): Promise<ProjectRole | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const role = data.role as ProjectRole;
  return allowedRoles.includes(role) ? role : null;
}

export function isGlobalAdmin(ctx: AuthenticatedContext): boolean {
  return ctx.profile?.account_role === "admin";
}

export function canCreateProjects(
  ctx: AuthenticatedContext,
  memberships: ProjectMembershipSummary[]
): boolean {
  return (
    isGlobalAdmin(ctx) ||
    memberships.some((m) => m.role === "manager")
  );
}

/**
 * Resolves the best default workspace path for a signed-in user based on
 * their actual account role and project memberships (never client-supplied role claims).
 * Global Admins land on /admin; unassigned member accounts land on /welcome.
 */
export function resolveDefaultWorkspacePath(
  memberships: ProjectMembershipSummary[],
  accountRole?: "member" | "admin" | null
): "/admin" | "/manager" | "/worker" | "/client" | "/welcome" {
  return resolveWorkspaceForMemberships(memberships, accountRole);
}
