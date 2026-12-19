import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { updatePasswordSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const rl = await checkRateLimit({
    actorKey: ctx.userId,
    endpoint: "POST:/api/auth/password",
    limit: 10,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many password update attempts. Please wait a few minutes.",
      429
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updatePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (error) {
    return apiError(
      "PASSWORD_UPDATE_FAILED",
      error.message || "Unable to update password right now.",
      400
    );
  }

  return apiSuccess({ updated: true });
}
