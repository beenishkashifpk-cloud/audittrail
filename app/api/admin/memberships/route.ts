import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import {
  adminAssignMembershipSchema,
  adminRemoveMembershipSchema,
} from "@/lib/domain/schemas";
import {
  assignProjectMembershipByAdmin,
  removeProjectMembershipByAdmin,
} from "@/lib/server/admin";
import { getAuthenticatedContext } from "@/lib/server/auth";

export async function POST(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }
  if (ctx.profile?.account_role !== "admin") {
    return apiError("FORBIDDEN", "Administrator access is required.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = adminAssignMembershipSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await assignProjectMembershipByAdmin(ctx.userId, parsed.data);
  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}

export async function DELETE(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }
  if (ctx.profile?.account_role !== "admin") {
    return apiError("FORBIDDEN", "Administrator access is required.", 403);
  }

  const { searchParams } = new URL(request.url);
  const queryProjectId = searchParams.get("projectId");
  const queryUserId = searchParams.get("userId");

  let candidate: unknown;
  if (queryProjectId || queryUserId) {
    candidate = {
      projectId: queryProjectId ?? "",
      userId: queryUserId ?? "",
    };
  } else {
    try {
      candidate = await request.json();
    } catch {
      return apiError(
        "INVALID_ID",
        "Valid projectId and userId are required.",
        400
      );
    }
  }

  const parsed = adminRemoveMembershipSchema.safeParse(candidate);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await removeProjectMembershipByAdmin(ctx.userId, parsed.data);
  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}
