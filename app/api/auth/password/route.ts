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
    failClosed: true,
  });
  if (!rl.allowed) {
    if (rl.unavailable) {
      return apiError(
        "RATE_LIMIT_UNAVAILABLE",
        "Password updates are temporarily unavailable. Please try again shortly.",
        503
      );
    }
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
    console.error("[api:PASSWORD_UPDATE_FAILED]", {
      code: (error as { code?: unknown }).code ?? null,
      status: (error as { status?: unknown }).status ?? null,
    });
    const code =
      typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "";
    const msg = typeof error.message === "string" ? error.message.toLowerCase() : "";

    if (code === "same_password" || msg.includes("different from the old password")) {
      return apiError(
        "PASSWORD_UPDATE_FAILED",
        "Your new password must be different from your current password.",
        400
      );
    }
    if (code === "weak_password" || msg.includes("password should be") || msg.includes("weak password")) {
      return apiError(
        "PASSWORD_UPDATE_FAILED",
        "Please choose a stronger password that meets account requirements.",
        400
      );
    }
    if (
      code === "reauthentication_needed" ||
      msg.includes("reauthentication") ||
      msg.includes("session expired")
    ) {
      return apiError(
        "PASSWORD_UPDATE_FAILED",
        "Please sign in again or reopen your reset link before changing your password.",
        401
      );
    }

    return apiError(
      "PASSWORD_UPDATE_FAILED",
      "Unable to update your password right now. Please retry.",
      400
    );
  }

  return apiSuccess({ updated: true });
}
