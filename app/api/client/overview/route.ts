import { apiError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { getClientPortalOverview } from "@/lib/server/client-portal";

export async function GET(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") || undefined;

  const res = await getClientPortalOverview(ctx.userId, projectId);
  if (!res.ok) {
    return apiError(res.code, res.message, res.status);
  }

  return apiSuccess(res.data);
}
