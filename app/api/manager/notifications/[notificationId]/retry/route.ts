import { apiError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { retryNotificationDelivery } from "@/lib/server/notifications";

export async function POST(
  _request: Request,
  context: { params: Promise<{ notificationId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { notificationId } = await context.params;
  const res = await retryNotificationDelivery({
    actorId: ctx.userId,
    notificationId,
  });

  if (!res.ok) {
    return apiError(res.code, res.message, res.status);
  }

  return apiSuccess({
    deliveryStatus: res.deliveryStatus,
    error: res.error ?? null,
  });
}
