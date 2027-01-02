import { z } from "zod";
import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { adminUserStatusSchema } from "@/lib/domain/schemas";
import { setUserAccountStatusByAdmin } from "@/lib/server/admin";
import { getAuthenticatedContext } from "@/lib/server/auth";

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }
  if (ctx.profile?.account_role !== "admin") {
    return apiError("FORBIDDEN", "Administrator access is required.", 403);
  }

  const { userId } = await context.params;
  if (!uuidSchema.safeParse(userId).success) {
    return apiError("INVALID_ID", "Valid user ID is required.", 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = adminUserStatusSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await setUserAccountStatusByAdmin(
    ctx.userId,
    userId,
    parsed.data.action,
    parsed.data.reason
  );

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}
