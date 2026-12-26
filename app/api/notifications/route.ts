import { apiError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { getUserInAppNotifications } from "@/lib/server/notifications";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const res = await getUserInAppNotifications(ctx.userId);
  if (!res.ok) {
    return apiError("NOTIFICATIONS_LOAD_FAILED", res.error, 500);
  }

  return apiSuccess({
    items: res.items,
    unreadCount: res.unreadCount,
  });
}
