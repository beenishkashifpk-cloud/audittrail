import { apiError, apiSuccess } from "@/lib/api/response";
import { getAdminDashboardData } from "@/lib/server/admin";
import { getAuthenticatedContext } from "@/lib/server/auth";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }
  if (ctx.profile?.account_role !== "admin") {
    return apiError("FORBIDDEN", "Administrator access is required.", 403);
  }

  try {
    const data = await getAdminDashboardData();
    return apiSuccess(data);
  } catch (err) {
    console.error(
      "[api:ADMIN_OVERVIEW_FAILED]",
      err instanceof Error ? err.message : "unknown"
    );
    return apiError(
      "ADMIN_OVERVIEW_FAILED",
      "Unable to load administrator overview right now.",
      500
    );
  }
}
