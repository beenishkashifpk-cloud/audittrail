import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { assignWorkerSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; milestoneId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId, milestoneId } = await context.params;
  if (
    !uuidSchema.safeParse(projectId).success ||
    !uuidSchema.safeParse(milestoneId).success
  ) {
    return apiError("INVALID_ID", "Invalid project or milestone ID.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can assign workers.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = assignWorkerSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("milestone_assignments")
    .upsert(
      {
        project_id: projectId,
        milestone_id: milestoneId,
        worker_id: parsed.data.workerId,
        status: "active",
        assigned_by: ctx.userId,
      },
      { onConflict: "milestone_id,worker_id" }
    )
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "ASSIGNMENT_FAILED",
      error,
      "Unable to assign worker right now.",
      400
    );
  }

  return apiSuccess(data, 201);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ projectId: string; milestoneId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId, milestoneId } = await context.params;
  const { searchParams } = new URL(request.url);
  const workerId = searchParams.get("workerId");

  if (
    !uuidSchema.safeParse(projectId).success ||
    !uuidSchema.safeParse(milestoneId).success ||
    !uuidSchema.safeParse(workerId).success
  ) {
    return apiError("INVALID_ID", "Valid projectId, milestoneId, and workerId are required.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can revoke assignments.", 403);
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("milestone_assignments")
    .update({ status: "revoked" })
    .eq("project_id", projectId)
    .eq("milestone_id", milestoneId)
    .eq("worker_id", workerId);

  if (error) {
    return apiSafeDatabaseError(
      "REVOKE_FAILED",
      error,
      "Unable to remove worker assignment right now.",
      400
    );
  }

  return apiSuccess({ milestoneId, workerId, status: "revoked" });
}
