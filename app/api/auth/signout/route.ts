import { apiError, apiSuccess } from "@/lib/api/response";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return apiError("SIGNOUT_FAILED", error.message, 500);
    }
    return apiSuccess({ signedOut: true });
  } catch (err) {
    return apiError(
      "SIGNOUT_ERROR",
      err instanceof Error ? err.message : "Failed to sign out",
      500
    );
  }
}
