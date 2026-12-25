import "server-only";

import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import {
  calculateClientProjectProgress,
  toClientMilestoneStatus,
  type ClientActivityEntry,
  type ClientApprovedEvidenceDetail,
  type ClientApprovedEvidenceItem,
  type ClientMilestoneTimelineItem,
  type ClientPortalOverview,
  type ClientProjectCard,
  type ClientSiteSummary,
} from "@/lib/domain/client-portal";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  ProjectStatus,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  verifyProjectRole,
} from "@/lib/server/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Short-lived private signed Storage URL TTL for Client viewing (120 seconds). */
export const CLIENT_SIGNED_URL_TTL_SECONDS = 120;

const uuidSchema = z.string().uuid();

interface ApprovedEvidenceRpcRow {
  submission_id: string;
  project_id: string;
  milestone_id: string;
  milestone_title: string;
  milestone_due_at: string;
  site_id: string;
  site_name: string;
  site_timezone: string;
  storage_path: string;
  mime_type: string;
  image_width: number;
  image_height: number;
  received_at: string;
  approved_at: string | null;
  location_status: string | null;
  distance_from_site_meters: number | null;
  duplicate_status: string | null;
}

async function signEvidencePaths(
  paths: string[]
): Promise<Map<string, string | null>> {
  const signedMap = new Map<string, string | null>();
  if (paths.length === 0) return signedMap;

  const admin = createAdminSupabaseClient();
  const results = await Promise.all(
    paths.map(async (storagePath) => {
      try {
        const { data } = await admin.storage
          .from("evidence")
          .createSignedUrl(storagePath, CLIENT_SIGNED_URL_TTL_SECONDS);
        return [storagePath, data?.signedUrl ?? null] as const;
      } catch {
        return [storagePath, null] as const;
      }
    })
  );

  for (const [p, url] of results) {
    signedMap.set(p, url);
  }
  return signedMap;
}

/**
 * Loads the authorized Client Progress Portal overview strictly from real database rows.
 * Security invariants:
 * - Restricts every project, site, milestone, and evidence query to projects where the user
 *   holds `'client'` role (or `'manager'` inspecting client view).
 * - Blocks worker-only users and unauthorized `projectId` parameters with 403.
 * - Never selects unapproved submissions, rejection reasons, or worker identities.
 * - Never returns raw `storage_path` to the caller; only 120s server-signed URLs for approved rows.
 */
export async function getClientPortalOverview(
  userId: string,
  requestedProjectId?: string
): Promise<
  | { ok: true; data: ClientPortalOverview }
  | { ok: false; status: 400 | 403 | 500; code: string; message: string }
> {
  if (requestedProjectId && !uuidSchema.safeParse(requestedProjectId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PROJECT_ID",
      message: "Invalid project identifier.",
    };
  }

  const memberships = await getUserProjectMemberships(userId);
  const clientOrManagerProjectIds = Array.from(
    new Set(
      memberships
        .filter((m) => m.role === "client" || m.role === "manager")
        .map((m) => m.project_id)
    )
  );

  // Worker-only user attempting to access Client portal => 403
  if (memberships.length > 0 && clientOrManagerProjectIds.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Your account does not hold Client portal access on any project.",
    };
  }

  // Explicit cross-project IDOR check before touching database queries
  if (
    requestedProjectId &&
    !clientOrManagerProjectIds.includes(requestedProjectId)
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_PROJECT",
      message: "You are not authorized to view that project.",
    };
  }

  if (clientOrManagerProjectIds.length === 0) {
    return {
      ok: true,
      data: {
        projects: [],
        selectedProjectId: null,
        milestones: [],
        approvedEvidence: [],
        recentActivity: [],
        aggregate: {
          assignedProjects: 0,
          totalMilestones: 0,
          completedMilestones: 0,
          pendingMilestones: 0,
          approvedEvidenceCount: 0,
          overallProgressPercent: 0,
        },
      },
    };
  }

  const supabase = await createServerSupabaseClient();
  const admin = createAdminSupabaseClient();

  // Read authorized projects plus scoped DB RPCs (0013 blocks direct Client base-table reads
  // on sites, milestones, and project_policies to prevent PostgREST exposure of sensitive fields).
  const [projectsRes, siteRpcResults, milestoneRpcResults, policyRpcResults, penaltiesRes] =
    await Promise.all([
      supabase
        .from("projects")
        .select("id, name, code, description, status")
        .in("id", clientOrManagerProjectIds)
        .order("created_at", { ascending: false }),
      Promise.all(
        clientOrManagerProjectIds.map((pid) =>
          supabase.rpc("get_project_sites", { p_project_id: pid })
        )
      ),
      Promise.all(
        clientOrManagerProjectIds.map((pid) =>
          supabase.rpc("get_client_project_milestones", { p_project_id: pid })
        )
      ),
      Promise.all(
        clientOrManagerProjectIds.map((pid) =>
          supabase.rpc("get_client_project_policies", { p_project_id: pid })
        )
      ),
      supabase
        .from("penalty_assessments")
        .select("project_id, status")
        .in("project_id", clientOrManagerProjectIds),
    ]);

  const loadError =
    projectsRes.error ??
    siteRpcResults.find((r) => r.error)?.error ??
    milestoneRpcResults.find((r) => r.error)?.error ??
    policyRpcResults.find((r) => r.error)?.error;
  if (loadError) {
    console.error("[client-portal:CLIENT_PORTAL_LOAD_FAILED]", loadError);
    const { safeMessage } = sanitizeDatabaseError(
      loadError,
      "Unable to load authorized project data right now."
    );
    return {
      ok: false,
      status: 500,
      code: "CLIENT_PORTAL_LOAD_FAILED",
      message: safeMessage,
    };
  }

  const projectsList = projectsRes.data ?? [];
  const sitesList = siteRpcResults
    .flatMap((r) => (Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []))
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
  const milestonesList = milestoneRpcResults
    .flatMap((r) => (Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []))
    .sort((a, b) => String(a.due_at ?? "").localeCompare(String(b.due_at ?? "")));
  const policiesList = policyRpcResults.flatMap((r) =>
    Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []
  );
  const policyByProject = new Map(
    policiesList.map((p) => [
      p.project_id as string,
      Boolean(p.client_can_view_penalties),
    ])
  );

  const penaltyCountByProject = new Map<string, number>();
  for (const pa of penaltiesRes.data ?? []) {
    if (pa.status !== "disabled_unconfirmed") {
      penaltyCountByProject.set(
        pa.project_id as string,
        (penaltyCountByProject.get(pa.project_id as string) ?? 0) + 1
      );
    }
  }

  // Fetch approved-only evidence rows via service_role security-definer RPC scoped to authorized projects
  const evidenceRpcResults = await Promise.all(
    projectsList.map((p) =>
      admin.rpc("get_client_approved_evidence_records", {
        p_project_id: p.id,
        p_actor_id: userId,
      })
    )
  );

  const rawApprovedRows: ApprovedEvidenceRpcRow[] = [];
  for (const res of evidenceRpcResults) {
    if (res.error) {
      console.error("[client-portal:EVIDENCE_RPC_FAILED]", res.error);
      const { safeMessage } = sanitizeDatabaseError(
        res.error,
        "Unable to load approved evidence right now."
      );
      return {
        ok: false,
        status: 500,
        code: "CLIENT_PORTAL_LOAD_FAILED",
        message: safeMessage,
      };
    }
    if (Array.isArray(res.data)) {
      rawApprovedRows.push(...(res.data as ApprovedEvidenceRpcRow[]));
    }
  }

  // Sign ONLY approved storage paths server-side (120s TTL)
  const pathsToSign = Array.from(
    new Set(rawApprovedRows.map((r) => r.storage_path))
  );
  const signedByPath = await signEvidencePaths(pathsToSign);

  const projectById = new Map(projectsList.map((p) => [p.id as string, p]));
  const siteById = new Map(sitesList.map((s) => [s.id as string, s]));

  const approvedEvidenceAll: ClientApprovedEvidenceItem[] = rawApprovedRows.map(
    (r) => {
      const proj = projectById.get(r.project_id);
      return {
        submissionId: r.submission_id,
        projectId: r.project_id,
        projectName: (proj?.name as string) ?? "Project",
        projectCode: (proj?.code as string | null) ?? null,
        milestoneId: r.milestone_id,
        milestoneTitle: r.milestone_title,
        milestoneDueAt: r.milestone_due_at,
        siteId: r.site_id,
        siteName: r.site_name,
        siteTimezone: r.site_timezone,
        mimeType: r.mime_type,
        imageWidth: Number(r.image_width),
        imageHeight: Number(r.image_height),
        receivedAt: r.received_at,
        approvedAt: r.approved_at,
        signedImageUrl: signedByPath.get(r.storage_path) ?? null,
        signedUrlExpiresInSeconds: CLIENT_SIGNED_URL_TTL_SECONDS,
        locationStatus: (r.location_status as LocationStatus | null) ?? null,
        distanceFromSiteMeters:
          r.distance_from_site_meters !== null &&
          r.distance_from_site_meters !== undefined
            ? Number(r.distance_from_site_meters)
            : null,
        duplicateStatus: (r.duplicate_status as DuplicateStatus | null) ?? null,
      };
    }
  );

  const projectCards: ClientProjectCard[] = projectsList.map((p) => {
    const pid = p.id as string;
    const pSites: ClientSiteSummary[] = sitesList
      .filter((s) => s.project_id === pid)
      .map((s) => ({
        id: s.id as string,
        projectId: pid,
        name: s.name as string,
        address: (s.address as string | null) ?? null,
        timezone: (s.timezone as string) ?? "UTC",
      }));

    const pMilestones = milestonesList.filter((m) => m.project_id === pid);
    const progress = calculateClientProjectProgress(
      pMilestones.map((m) => m.status as MilestoneStatus)
    );
    const pEvidence = approvedEvidenceAll.filter((e) => e.projectId === pid);
    const latestApproved = pEvidence
      .map((e) => e.approvedAt ?? e.receivedAt)
      .sort()
      .reverse()[0];
    const nextPending = pMilestones.find((m) => m.status !== "approved");

    return {
      id: pid,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      description: (p.description as string | null) ?? null,
      status: p.status as ProjectStatus,
      siteCount: pSites.length,
      sites: pSites,
      progress,
      approvedEvidenceCount: pEvidence.length,
      latestApprovedAt: latestApproved ?? null,
      nextMilestoneDueAt: (nextPending?.due_at as string | undefined) ?? null,
      penaltiesVisible: policyByProject.get(pid) ?? false,
      recordedPenaltiesCount: penaltyCountByProject.get(pid) ?? 0,
    };
  });

  const scopedMilestones = requestedProjectId
    ? milestonesList.filter((m) => m.project_id === requestedProjectId)
    : milestonesList;

  const milestones: ClientMilestoneTimelineItem[] = scopedMilestones.map((m) => {
    const isApproved = m.status === "approved";
    return {
      id: m.id as string,
      projectId: m.project_id as string,
      projectName:
        (projectById.get(m.project_id as string)?.name as string) ?? "Project",
      siteId: m.site_id as string,
      siteName:
        (siteById.get(m.site_id as string)?.name as string) ?? "Site",
      title: m.title as string,
      dueAt: m.due_at as string,
      status: toClientMilestoneStatus(m.status as MilestoneStatus),
      approvedAt: isApproved ? ((m.reviewed_at as string | null) ?? null) : null,
      approvedSubmissionId: isApproved
        ? ((m.approved_submission_id as string | null) ?? null)
        : null,
    };
  });

  const approvedEvidence = requestedProjectId
    ? approvedEvidenceAll.filter((e) => e.projectId === requestedProjectId)
    : approvedEvidenceAll;

  const recentActivity: ClientActivityEntry[] = approvedEvidence
    .slice(0, 8)
    .map((ev) => ({
      id: ev.submissionId,
      projectId: ev.projectId,
      projectName: ev.projectName,
      siteName: ev.siteName,
      milestoneTitle: ev.milestoneTitle,
      submissionId: ev.submissionId,
      approvedAt: ev.approvedAt ?? ev.receivedAt,
    }));

  const aggregateProgress = calculateClientProjectProgress(
    scopedMilestones.map((m) => m.status as MilestoneStatus)
  );

  return {
    ok: true,
    data: {
      projects: projectCards,
      selectedProjectId: requestedProjectId ?? null,
      milestones,
      approvedEvidence,
      recentActivity,
      aggregate: {
        assignedProjects: requestedProjectId ? 1 : projectCards.length,
        totalMilestones: aggregateProgress.totalMilestones,
        completedMilestones: aggregateProgress.completedMilestones,
        pendingMilestones: aggregateProgress.pendingMilestones,
        approvedEvidenceCount: approvedEvidence.length,
        overallProgressPercent: aggregateProgress.progressPercent,
      },
    },
  };
}

/**
 * Loads a single Manager-Approved evidence detail record for an authorized Client.
 * Security invariants:
 * - Strictly refuses unapproved (`pending_review`, `rejected`, `superseded`) submissions with 404/403
 *   WITHOUT ever minting a Storage signed URL.
 * - Verifies explicit project role membership (`client` or `manager`) on the submission's project.
 * - Never returns private `storage_path` to callers.
 */
export async function getClientApprovedEvidenceDetail(
  userId: string,
  submissionId: string
): Promise<
  | { ok: true; data: ClientApprovedEvidenceDetail }
  | { ok: false; status: 400 | 403 | 404 | 500 | 503; code: string; message: string }
> {
  if (!uuidSchema.safeParse(submissionId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SUBMISSION_ID",
      message: "Invalid evidence submission identifier.",
    };
  }

  const notFoundResult = {
    ok: false as const,
    status: 404 as const,
    code: "EVIDENCE_NOT_FOUND",
    message: "Approved evidence record not found.",
  };

  // Enforce Client/Manager portal role upfront before touching submission lookups
  // so worker-only accounts cannot probe submission UUIDs.
  const memberships = await getUserProjectMemberships(userId);
  const clientOrManagerProjectIds = memberships
    .filter((m) => m.role === "client" || m.role === "manager")
    .map((m) => m.project_id);

  if (memberships.length > 0 && clientOrManagerProjectIds.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Your account does not hold Client portal access on any project.",
    };
  }

  if (clientOrManagerProjectIds.length === 0) {
    return notFoundResult;
  }

  const admin = createAdminSupabaseClient();

  // Check existence + approval status + project_id server-side FIRST before signing anything.
  // Return a uniform 404 for nonexistent, unauthorized-project, and unapproved submissions
  // to prevent submission UUID existence/state enumeration.
  const { data: subCheck, error: subErr } = await admin
    .from("submissions")
    .select("id, project_id, milestone_id, review_status, storage_path")
    .eq("id", submissionId)
    .maybeSingle();

  if (subErr) {
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Failed to verify client evidence record.",
    };
  }

  const role = subCheck
    ? await verifyProjectRole(subCheck.project_id as string, userId, [
        "client",
        "manager",
      ])
    : null;

  if (!subCheck || !role || subCheck.review_status !== "approved") {
    return notFoundResult;
  }

  const { data: rpcRows, error: rpcErr } = await admin.rpc(
    "get_client_single_approved_evidence",
    { p_submission_id: submissionId, p_actor_id: userId }
  );

  if (rpcErr) {
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      rpcErr,
      "You are not authorized to access evidence from this project."
    );
    return {
      ok: false,
      status: isMissingObject ? 503 : 403,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "FORBIDDEN",
      message: safeMessage,
    };
  }

  const row = (Array.isArray(rpcRows) ? rpcRows[0] : rpcRows) as
    | {
        submission_id: string;
        project_id: string;
        project_name: string;
        project_code: string | null;
        project_status: string;
        milestone_id: string;
        milestone_title: string;
        milestone_description: string | null;
        milestone_due_at: string;
        site_id: string;
        site_name: string;
        site_address: string | null;
        site_timezone: string;
        storage_path: string;
        mime_type: string;
        image_width: number;
        image_height: number;
        received_at: string;
        approved_at: string | null;
        location_status: string | null;
        distance_from_site_meters: number | null;
        duplicate_status: string | null;
      }
    | null
    | undefined;

  if (!row) {
    return notFoundResult;
  }

  let signedImageUrl: string | null = null;
  let signedUrlError: string | null = null;
  const { data: signedData, error: signErr } = await admin.storage
    .from("evidence")
    .createSignedUrl(row.storage_path, CLIENT_SIGNED_URL_TTL_SECONDS);

  if (signErr || !signedData?.signedUrl) {
    if (signErr) {
      console.error("[client-portal:SIGN_URL_FAILED]", signErr);
    }
    signedUrlError =
      "Short-lived signed image link could not be generated right now.";
  } else {
    signedImageUrl = signedData.signedUrl;
  }

  return {
    ok: true,
    data: {
      submissionId: row.submission_id,
      projectId: row.project_id,
      projectName: row.project_name,
      projectCode: row.project_code,
      projectStatus: row.project_status as ProjectStatus,
      milestoneId: row.milestone_id,
      milestoneTitle: row.milestone_title,
      milestoneDescription: row.milestone_description,
      milestoneDueAt: row.milestone_due_at,
      siteId: row.site_id,
      siteName: row.site_name,
      siteAddress: row.site_address,
      siteTimezone: row.site_timezone,
      mimeType: row.mime_type,
      imageWidth: Number(row.image_width),
      imageHeight: Number(row.image_height),
      receivedAt: row.received_at,
      approvedAt: row.approved_at,
      signedImageUrl,
      signedUrlExpiresInSeconds: CLIENT_SIGNED_URL_TTL_SECONDS,
      signedUrlError,
      locationStatus: (row.location_status as LocationStatus | null) ?? null,
      distanceFromSiteMeters:
        row.distance_from_site_meters !== null &&
        row.distance_from_site_meters !== undefined
          ? Number(row.distance_from_site_meters)
          : null,
      duplicateStatus: (row.duplicate_status as DuplicateStatus | null) ?? null,
    },
  };
}
