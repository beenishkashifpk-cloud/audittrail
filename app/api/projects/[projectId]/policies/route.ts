import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { updateProjectPolicySchema } from "@/lib/domain/schemas";
import { getMissingPenaltyRuleFields } from "@/lib/domain/state-machine";
import type { ProjectPolicy } from "@/lib/domain/types";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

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
    return apiError("FORBIDDEN", "Only project managers can update policies.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updateProjectPolicySchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data: currentPolicy, error: fetchErr } = await supabase
    .from("project_policies")
    .select("*")
    .eq("project_id", projectId)
    .single();

  if (fetchErr || !currentPolicy) {
    return apiError("NOT_FOUND", "Project policy not found.", 404);
  }

  const mergedPolicy: ProjectPolicy = {
    ...(currentPolicy as ProjectPolicy),
    ...parsed.data,
  };

  // HARD GUARD: Never allow penalty enforcement while required business rules remain UNCONFIRMED
  if (mergedPolicy.penalty_enforcement_enabled) {
    const missing = getMissingPenaltyRuleFields(mergedPolicy);
    if (missing.length > 0) {
      return apiError(
        "INCOMPLETE_PENALTY_RULES",
        "Penalty enforcement cannot be enabled until all required penalty and weather rules are confirmed.",
        400,
        { missingFields: missing }
      );
    }
  }

  const { data, error } = await supabase
    .from("project_policies")
    .update({
      ...parsed.data,
      updated_by: ctx.userId,
    })
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "POLICY_UPDATE_FAILED",
      error,
      "Unable to save project settings right now.",
      400
    );
  }

  return apiSuccess(data);
}
