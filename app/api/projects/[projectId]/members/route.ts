import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { addProjectMemberSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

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
    return apiError("FORBIDDEN", "Only project managers can add team members.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = addProjectMemberSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const rate = await checkRateLimit({
    actorKey: ctx.userId,
    endpoint: "POST:/api/projects/members",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    if (rate.unavailable) {
      return apiError(
        "RATE_LIMIT_UNAVAILABLE",
        "Team member updates are temporarily unavailable. Please try again shortly.",
        503
      );
    }
    return apiError(
      "RATE_LIMITED",
      "Too many member lookup requests. Wait a moment and try again.",
      429
    );
  }

  const admin = createAdminSupabaseClient();
  const { data: targetProfile, error: lookupError } = await admin
    .from("profiles")
    .select("id, full_name, email")
    .ilike("email", escapeLikePattern(parsed.data.email))
    .maybeSingle();

  if (lookupError) {
    return apiSafeDatabaseError(
      "LOOKUP_FAILED",
      lookupError,
      "Unable to look up registered account right now.",
      500
    );
  }

  if (!targetProfile) {
    return apiError(
      "USER_NOT_FOUND",
      "No registered AuditTrail account matches that email. Ask the user to sign up first.",
      404
    );
  }

  if (targetProfile.id === ctx.userId) {
    if (parsed.data.role !== "manager") {
      return apiError(
        "CANNOT_DEMOTE_SELF",
        "You cannot demote yourself from the manager role.",
        400
      );
    }
    return apiError(
      "ALREADY_MANAGER",
      "You are already a manager of this project.",
      400
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("project_members")
    .upsert(
      {
        project_id: projectId,
        user_id: targetProfile.id,
        role: parsed.data.role,
        added_by: ctx.userId,
      },
      { onConflict: "project_id,user_id" }
    )
    .select("id, project_id, user_id, role, created_at")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "MEMBER_ADD_FAILED",
      error,
      "Unable to add team member right now.",
      400
    );
  }

  return apiSuccess({ ...data, profile: targetProfile }, 201);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId } = await context.params;
  const { searchParams } = new URL(request.url);
  const memberUserId = searchParams.get("userId");

  if (
    !uuidSchema.safeParse(projectId).success ||
    !uuidSchema.safeParse(memberUserId).success
  ) {
    return apiError("INVALID_ID", "Valid projectId and userId are required.", 400);
  }

  if (memberUserId === ctx.userId) {
    return apiError(
      "CANNOT_REMOVE_SELF",
      "You cannot remove yourself from the project.",
      400
    );
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can remove members.", 403);
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("project_members")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", memberUserId);

  if (error) {
    return apiSafeDatabaseError(
      "MEMBER_REMOVE_FAILED",
      error,
      "Unable to remove team member right now.",
      400
    );
  }

  return apiSuccess({ removedUserId: memberUserId });
}
