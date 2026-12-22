import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const updateMilestoneMetaSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
});

export async function PATCH(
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
    return apiError("FORBIDDEN", "Only project managers can update milestones.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updateMilestoneMetaSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  if (parsed.data.description !== undefined) patch.description = parsed.data.description;
  if (parsed.data.dueAt !== undefined) patch.due_at = parsed.data.dueAt;

  if (Object.keys(patch).length === 0) {
    return apiError("EMPTY_UPDATE", "Provide at least one editable field.", 400);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("milestones")
    .update(patch)
    .eq("id", milestoneId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "MILESTONE_UPDATE_FAILED",
      error,
      "Unable to update milestone right now.",
      400
    );
  }

  return apiSuccess(data);
}
