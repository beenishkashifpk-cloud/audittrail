import { apiError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { getClientApprovedEvidenceDetail } from "@/lib/server/client-portal";

export async function GET(
  _request: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { submissionId } = await context.params;
  const res = await getClientApprovedEvidenceDetail(ctx.userId, submissionId);

  if (!res.ok) {
    return apiError(res.code, res.message, res.status);
  }

  return apiSuccess(res.data);
}
