import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { adminCreateUserSchema } from "@/lib/domain/schemas";
import { createOrInviteUserByAdmin } from "@/lib/server/admin";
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

  const parsed = adminCreateUserSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await createOrInviteUserByAdmin(ctx.userId, {
    mode: parsed.data.mode,
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    password: parsed.data.password,
    emailConfirmed: parsed.data.emailConfirmed,
  });

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data, result.status ?? 201);
}
