import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { updateProjectSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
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

  const role = await verifyProjectRole(projectId, ctx.userId, [
    "manager",
    "worker",
    "client",
  ]);
  if (!role) {
    return apiError("FORBIDDEN", "You do not have access to this project.", 403);
  }

  const isManager = role === "manager";
  const isClient = role === "client";

  const supabase = await createServerSupabaseClient();
  const [projectRes, policyRes, sitesRes, milestonesRes, membersRes, assignmentsRes] =
    await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).single(),
      isManager
        ? supabase
            .from("project_policies")
            .select("*")
            .eq("project_id", projectId)
            .single()
        : isClient
        ? supabase.rpc("get_client_project_policies", { p_project_id: projectId })
        : supabase.rpc("get_worker_project_policy", { p_project_id: projectId }),
      supabase.rpc("get_project_sites", { p_project_id: projectId }),
      isClient
        ? supabase.rpc("get_client_project_milestones", { p_project_id: projectId })
        : supabase
            .from("milestones")
            .select("*")
            .eq("project_id", projectId)
            .order("due_at", { ascending: true }),
      isManager
        ? supabase
            .from("project_members")
            .select(
              "id, project_id, user_id, role, created_at, profiles!project_members_user_id_fkey(id, full_name, email)"
            )
            .eq("project_id", projectId)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      role === "manager" || role === "worker"
        ? supabase
            .from("milestone_assignments")
            .select("id, milestone_id, worker_id, status, assigned_at")
            .eq("project_id", projectId)
            .eq("status", "active")
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (projectRes.error || !projectRes.data) {
    return apiError("NOT_FOUND", "Project not found.", 404);
  }

  const scopedLoadError =
    policyRes.error ?? sitesRes.error ?? milestonesRes.error;
  if (scopedLoadError) {
    return apiSafeDatabaseError(
      "QUERY_FAILED",
      scopedLoadError,
      "Unable to load project details right now.",
      500
    );
  }

  const rawPolicy = (
    Array.isArray(policyRes.data) ? policyRes.data[0] ?? null : policyRes.data
  ) as Record<string, unknown> | null;
  const scopedPolicy = !rawPolicy
    ? null
    : isManager
    ? rawPolicy
    : isClient
    ? {
        client_can_view_gps: Boolean(rawPolicy.client_can_view_gps),
        client_can_view_duplicate_flags: Boolean(
          rawPolicy.client_can_view_duplicate_flags
        ),
        client_can_view_penalties: Boolean(rawPolicy.client_can_view_penalties),
      }
    : {
        max_resubmissions: rawPolicy.max_resubmissions ?? null,
        max_acceptable_gps_accuracy_meters:
          rawPolicy.max_acceptable_gps_accuracy_meters ?? null,
        gps_borderline_band_meters: rawPolicy.gps_borderline_band_meters ?? null,
      };

  const clientCanViewGps = Boolean(rawPolicy?.client_can_view_gps);
  const rawSites = Array.isArray(sitesRes.data)
    ? (sitesRes.data as Array<Record<string, unknown>>)
    : [];
  const scopedSites = isClient
    ? rawSites.map((s) =>
        clientCanViewGps
          ? {
              id: s.id,
              project_id: s.project_id,
              name: s.name,
              address: s.address ?? null,
              latitude: s.latitude ?? null,
              longitude: s.longitude ?? null,
              radius_meters: s.radius_meters ?? null,
              timezone: s.timezone ?? "UTC",
            }
          : {
              id: s.id,
              project_id: s.project_id,
              name: s.name,
              address: s.address ?? null,
              timezone: s.timezone ?? "UTC",
            }
      )
    : rawSites;

  const rawMilestones = Array.isArray(milestonesRes.data)
    ? (milestonesRes.data as unknown as Array<Record<string, unknown>>)
    : [];
  const scopedMilestones = isClient
    ? rawMilestones.map((m) => {
        const isApproved = m.status === "approved";
        return {
          id: m.id,
          project_id: m.project_id,
          site_id: m.site_id,
          title: m.title,
          description: m.description ?? null,
          due_at: m.due_at,
          status: isApproved ? "approved" : "pending",
          approved_submission_id: isApproved
            ? (m.approved_submission_id ?? null)
            : null,
          reviewed_at: isApproved ? (m.reviewed_at ?? null) : null,
        };
      })
    : rawMilestones;

  return apiSuccess({
    project: projectRes.data,
    myRole: role,
    policy: scopedPolicy,
    sites: scopedSites,
    milestones: scopedMilestones,
    members: membersRes.data ?? [],
    assignments: assignmentsRes.data ?? [],
  });
}

export async function PATCH(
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
    return apiError("FORBIDDEN", "Only project managers can update projects.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = updateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("projects")
    .update(parsed.data)
    .eq("id", projectId)
    .select("*")
    .single();

  if (error) {
    return apiSafeDatabaseError(
      "PROJECT_UPDATE_FAILED",
      error,
      "Unable to update project right now.",
      400
    );
  }

  return apiSuccess(data);
}
