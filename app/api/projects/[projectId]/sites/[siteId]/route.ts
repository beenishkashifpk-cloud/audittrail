import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { createSiteSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string; siteId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId, siteId } = await context.params;
  if (
    !uuidSchema.safeParse(projectId).success ||
    !uuidSchema.safeParse(siteId).success
  ) {
    return apiError("INVALID_ID", "Invalid project or site ID.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can update sites.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = createSiteSchema.safeParse({
    ...(typeof body === "object" && body !== null ? body : {}),
    projectId,
  });
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  // Verify the site belongs to this project before updating (prevents cross-project IDOR)
  const { data: existing } = await supabase
    .from("sites")
    .select("id, project_id")
    .eq("id", siteId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!existing) {
    return apiError("NOT_FOUND", "Site not found in this project.", 404);
  }

  const { data, error } = await supabase.rpc("update_site_with_point", {
    p_site_id: siteId,
    p_name: parsed.data.name,
    p_address: parsed.data.address ?? null,
    p_notes: parsed.data.notes ?? null,
    p_longitude: parsed.data.longitude,
    p_latitude: parsed.data.latitude,
    p_radius_meters: parsed.data.radiusMeters,
    p_timezone: parsed.data.timezone,
  });

  if (error) {
    return apiSafeDatabaseError(
      "SITE_UPDATE_FAILED",
      error,
      "Unable to update site right now.",
      400
    );
  }

  const updated = Array.isArray(data) ? data[0] : data;
  return apiSuccess(updated);
}
