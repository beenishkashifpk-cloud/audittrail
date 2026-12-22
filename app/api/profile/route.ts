import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(100, "Full name must be 100 characters or fewer."),
});

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", ctx.userId)
    .select("id, full_name, email, account_role, updated_at")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "PROFILE_UPDATE_FAILED",
      error,
      "Unable to update your profile right now.",
      400
    );
  }

  return apiSuccess(data);
}
