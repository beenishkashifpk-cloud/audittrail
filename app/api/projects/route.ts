import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";
import { createProjectSchema } from "@/lib/domain/schemas";
import {
  canCreateProjects,
  getAuthenticatedContext,
  getUserProjectMemberships,
} from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const supabase = await createServerSupabaseClient();
  const { data: memberships, error: memErr } = await supabase
    .from("project_members")
    .select("project_id, role")
    .eq("user_id", ctx.userId);

  if (memErr) {
    return apiSafeDatabaseError(
      "QUERY_FAILED",
      memErr,
      "Unable to load project memberships right now.",
      500
    );
  }

  if (!memberships || memberships.length === 0) {
    return apiSuccess([]);
  }

  const projectIds = memberships.map((m) => m.project_id as string);
  const roleByProject = new Map(
    memberships.map((m) => [m.project_id as string, m.role as string])
  );
  const nonClientProjectIds = memberships
    .filter((m) => m.role === "manager" || m.role === "worker")
    .map((m) => m.project_id as string);
  const clientProjectIds = memberships
    .filter((m) => m.role === "client")
    .map((m) => m.project_id as string);

  const [projectsRes, nonClientSitesRes, nonClientMilestonesRes, clientSiteRpcs, clientMilestoneRpcs] =
    await Promise.all([
      supabase
        .from("projects")
        .select("id, name, code, description, status, created_by, created_at, updated_at")
        .in("id", projectIds)
        .order("created_at", { ascending: false }),
      nonClientProjectIds.length > 0
        ? supabase
            .from("sites")
            .select("id, project_id")
            .in("project_id", nonClientProjectIds)
        : Promise.resolve({ data: [], error: null }),
      nonClientProjectIds.length > 0
        ? supabase
            .from("milestones")
            .select("id, project_id, status")
            .in("project_id", nonClientProjectIds)
        : Promise.resolve({ data: [], error: null }),
      Promise.all(
        clientProjectIds.map((pid) =>
          supabase.rpc("get_project_sites", { p_project_id: pid })
        )
      ),
      Promise.all(
        clientProjectIds.map((pid) =>
          supabase.rpc("get_client_project_milestones", { p_project_id: pid })
        )
      ),
    ]);

  const queryError =
    projectsRes.error ??
    nonClientSitesRes.error ??
    nonClientMilestonesRes.error ??
    clientSiteRpcs.find((r) => r.error)?.error ??
    clientMilestoneRpcs.find((r) => r.error)?.error;

  if (queryError) {
    return apiSafeDatabaseError(
      "QUERY_FAILED",
      queryError,
      "Unable to load projects right now.",
      500
    );
  }

  const allSites = [
    ...(nonClientSitesRes.data ?? []),
    ...clientSiteRpcs.flatMap((r) =>
      Array.isArray(r.data) ? (r.data as Array<{ project_id: string }>) : []
    ),
  ];
  const allMilestones = [
    ...(nonClientMilestonesRes.data ?? []),
    ...clientMilestoneRpcs.flatMap((r) =>
      Array.isArray(r.data)
        ? (r.data as Array<{ project_id: string; status: string }>)
        : []
    ),
  ];

  const siteCount = new Map<string, number>();
  for (const s of allSites) {
    siteCount.set(s.project_id, (siteCount.get(s.project_id) ?? 0) + 1);
  }

  const milestoneStats = new Map<
    string,
    { total: number; approved: number; submitted: number; rejected: number; pending: number }
  >();
  for (const m of allMilestones) {
    const stat = milestoneStats.get(m.project_id) ?? {
      total: 0,
      approved: 0,
      submitted: 0,
      rejected: 0,
      pending: 0,
    };
    stat.total += 1;
    if (m.status === "approved") stat.approved += 1;
    else if (m.status === "submitted") stat.submitted += 1;
    else if (m.status === "rejected") stat.rejected += 1;
    else stat.pending += 1;
    milestoneStats.set(m.project_id, stat);
  }

  const enriched = (projectsRes.data ?? []).map((p) => ({
    ...p,
    myRole: roleByProject.get(p.id) ?? "client",
    siteCount: siteCount.get(p.id) ?? 0,
    milestones: milestoneStats.get(p.id) ?? {
      total: 0,
      approved: 0,
      submitted: 0,
      rejected: 0,
      pending: 0,
    },
  }));

  return apiSuccess(enriched);
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const memberships = await getUserProjectMemberships(ctx.userId);
  if (!canCreateProjects(ctx, memberships)) {
    return apiError(
      "FORBIDDEN",
      "Only authorized Project Managers or workspace administrators can create projects.",
      403
    );
  }

  const rate = await checkRateLimit({
    actorKey: ctx.userId,
    endpoint: "POST:/api/projects",
    limit: 10,
    windowSeconds: 3600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return rate.unavailable
      ? apiError(
          "RATE_LIMIT_UNAVAILABLE",
          "Service is temporarily busy. Please try again in a moment.",
          503
        )
      : apiError(
          "RATE_LIMITED",
          "Too many project creation requests. Wait a while before trying again.",
          429
        );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_project_with_owner", {
    p_name: parsed.data.name,
    p_code: parsed.data.code ?? null,
    p_description: parsed.data.description ?? null,
  });

  if (error) {
    return apiSafeDatabaseError(
      "PROJECT_CREATE_FAILED",
      error,
      "Unable to create the project right now. Please try again.",
      400
    );
  }

  return apiSuccess(data, 201);
}
