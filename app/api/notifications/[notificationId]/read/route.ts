import { z } from "zod";
import { apiError, apiSafeDatabaseError, apiSuccess } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function PATCH(
  _request: Request,
  context: { params: Promise<{ notificationId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { notificationId } = await context.params;
  if (!uuidSchema.safeParse(notificationId).success) {
    return apiError("INVALID_ID", "Invalid notification identifier.", 400);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("recipient_user_id", ctx.userId)
    .select("id, read_at")
    .maybeSingle();

  if (error) {
    return apiSafeDatabaseError(
      "NOTIFICATION_UPDATE_FAILED",
      error,
      "Unable to update notification right now.",
      400
    );
  }

  if (!data) {
    return apiError("NOT_FOUND", "Notification not found.", 404);
  }

  return apiSuccess(data);
}
