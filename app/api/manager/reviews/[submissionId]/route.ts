import { apiError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { getManagerSubmissionDetail } from "@/lib/server/reviews";

export async function GET(
  _request: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { submissionId } = await context.params;
  const result = await getManagerSubmissionDetail(ctx.userId, submissionId);

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}
