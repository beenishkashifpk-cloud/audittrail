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

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return apiError("INVALID_ID", "Invalid project ID.", 400);
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return apiError("FORBIDDEN", "Only project managers can create sites.", 403);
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
  const { data, error } = await supabase.rpc("create_site_with_point", {
    p_project_id: projectId,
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
      "SITE_CREATE_FAILED",
      error,
      "Unable to create site right now.",
      400
    );
  }

  const created = Array.isArray(data) ? data[0] : data;
  return apiSuccess(created, 201);
}
