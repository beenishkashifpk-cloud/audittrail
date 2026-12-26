import { apiError, apiSuccess } from "@/lib/api/response";
import {
  canCreateProjects,
  getAuthenticatedContext,
  getUserProjectMemberships,
} from "@/lib/server/auth";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const memberships = await getUserProjectMemberships(ctx.userId);
  const defaultWorkspace = resolveWorkspaceForMemberships(
    memberships,
    ctx.profile?.account_role
  );

  return apiSuccess({
    user: {
      id: ctx.userId,
      email: ctx.email,
      fullName: ctx.profile?.full_name ?? ctx.email.split("@")[0],
      accountRole: ctx.profile?.account_role ?? "member",
    },
    memberships,
    defaultWorkspace,
    canCreateProjects: canCreateProjects(ctx, memberships),
  });
}
