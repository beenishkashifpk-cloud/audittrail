import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { createMilestoneSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function POST(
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
    return apiError("FORBIDDEN", "Only project managers can create milestones.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = createMilestoneSchema.safeParse({
    ...(typeof body === "object" && body !== null ? body : {}),
    projectId,
  });
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  // Confirm site belongs to projectId before insert
  const { data: site } = await supabase
    .from("sites")
    .select("id")
    .eq("id", parsed.data.siteId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!site) {
    return apiError(
      "INVALID_SITE",
      "The selected site does not belong to this project.",
      400
    );
  }

  const { data, error } = await supabase
    .from("milestones")
    .insert({
      project_id: projectId,
      site_id: parsed.data.siteId,
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      due_at: parsed.data.dueAt,
      created_by: ctx.userId,
    })
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "MILESTONE_CREATE_FAILED",
      error,
      "Unable to create milestone right now.",
      400
    );
  }

  return apiSuccess(data, 201);
}
