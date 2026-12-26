import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { reviewQueueFilterSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { getManagerReviewQueue } from "@/lib/server/reviews";

export async function GET(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { searchParams } = new URL(request.url);
  const rawFilters = {
    projectId: searchParams.get("projectId") || undefined,
    siteId: searchParams.get("siteId") || undefined,
    milestoneId: searchParams.get("milestoneId") || undefined,
    reviewStatus: searchParams.get("reviewStatus") || undefined,
    verificationStatus: searchParams.get("verificationStatus") || undefined,
    duplicateStatus: searchParams.get("duplicateStatus") || undefined,
  };

  const parsed = reviewQueueFilterSchema.safeParse(rawFilters);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await getManagerReviewQueue(ctx.userId, parsed.data, {
    allowAdminEmpty: ctx.profile?.account_role === "admin",
  });
  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}
