import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { updateProjectSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return apiError("INVALID_ID", "Invalid project ID.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, [
    "manager",
    "worker",
    "client",
  ]);
  if (!role) {
    return apiError("FORBIDDEN", "You do not have access to this project.", 403);
  }

  const supabase = await createServerSupabaseClient();
  const [projectRes, policyRes, sitesRes, milestonesRes, membersRes, assignmentsRes] =
    await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).single(),
      supabase
        .from("project_policies")
        .select("*")
        .eq("project_id", projectId)
        .single(),
      supabase.rpc("get_project_sites", { p_project_id: projectId }),
      supabase
        .from("milestones")
        .select("*")
        .eq("project_id", projectId)
        .order("due_at", { ascending: true }),
      role === "manager"
        ? supabase
            .from("project_members")
            .select(
              "id, project_id, user_id, role, created_at, profiles!project_members_user_id_fkey(id, full_name, email)"
            )
            .eq("project_id", projectId)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      role === "manager" || role === "worker"
        ? supabase
            .from("milestone_assignments")
            .select("id, milestone_id, worker_id, status, assigned_at")
            .eq("project_id", projectId)
            .eq("status", "active")
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (projectRes.error || !projectRes.data) {
    return apiError("NOT_FOUND", "Project not found.", 404);
  }

  return apiSuccess({
    project: projectRes.data,
    myRole: role,
    policy: policyRes.data ?? null,
    sites: sitesRes.data ?? [],
    milestones: milestonesRes.data ?? [],
    members: membersRes.data ?? [],
    assignments: assignmentsRes.data ?? [],
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return apiError("INVALID_ID", "Invalid project ID.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can update projects.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("projects")
    .update(parsed.data)
    .eq("id", projectId)
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "PROJECT_UPDATE_FAILED",
      error,
      "Unable to update project right now.",
      400
    );
  }

  return apiSuccess(data);
}
