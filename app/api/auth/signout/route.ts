import { apiSafeDatabaseError, apiSuccess } from "@/lib/api/response";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return apiSafeDatabaseError(
        "SIGNOUT_FAILED",
        error,
        "Unable to sign out right now.",
        500
      );
    }
    return apiSuccess({ signedOut: true });
  } catch (err) {
    return apiSafeDatabaseError(
      "SIGNOUT_ERROR",
      err,
      "Unable to sign out right now.",
      500
    );
  }
}
