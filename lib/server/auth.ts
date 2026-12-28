import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Profile, ProjectRole } from "@/lib/domain/types";

const getRequestSupabaseClient = cache(async () => createServerSupabaseClient());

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

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, full_name, email, account_role, created_at, updated_at")
      .eq("id", user.id)
      .maybeSingle();

    return {
      userId: user.id,
      email: user.email,
      profile: (profile as Profile | null) ?? null,
    };
  }
);

export async function requireAuthenticatedPage(): Promise<AuthenticatedContext> {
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

export function canCreateProjects(
  ctx: AuthenticatedContext,
  memberships: ProjectMembershipSummary[]
): boolean {
  return (
    ctx.profile?.account_role === "admin" ||
    memberships.some((m) => m.role === "manager")
  );
}

/**
 * Resolves the best default workspace path for a signed-in user based on
 * their actual project memberships (never client-supplied role claims).
 * Unassigned member accounts land on the neutral /welcome Pending Access page.
 */
export function resolveDefaultWorkspacePath(
  memberships: ProjectMembershipSummary[],
  accountRole?: "member" | "admin" | null
): "/manager" | "/worker" | "/client" | "/welcome" {
  return resolveWorkspaceForMemberships(memberships, accountRole);
}
