import "server-only";

import { sanitizeWorkerRetakeNote } from "@/lib/domain/display-text";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
} from "@/lib/domain/types";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type { createServerSupabaseClient } from "@/lib/supabase/server";

const WORKER_SIGNED_URL_TTL_SECONDS = 900;

export interface EnrichedWorkerSubmissionRow {
  id: string;
  milestoneId: string;
  milestoneTitle: string;
  projectName: string;
  siteName: string;
  siteRadiusMeters: number | null;
  milestoneStatus: MilestoneStatus;
  retakeNote: string | null;
  submissionCount: number;
  maxResubmissions: number | null;
  attemptNumber: number;
  receivedAt: string;
  capturedAt: string | null;
  distanceMeters: number | null;
  gpsAccuracyMeters: number | null;
  locationStatus: LocationStatus;
  duplicateStatus: DuplicateStatus;
  reviewStatus: SubmissionReviewStatus;
  signedImageUrl: string | null;
}

interface RawWorkerSubmissionRow {
  id: string;
  project_id: string;
  milestone_id: string;
  attempt_number: number;
  storage_path: string | null;
  received_at: string;
  captured_at: string | null;
  distance_from_site_meters: number | null;
  gps_accuracy_meters: number | null;
  location_status: string | null;
  duplicate_status: string | null;
  review_status: string | null;
}

interface MilestoneMeta {
  title: string;
  projectName: string;
  siteName: string;
  siteRadiusMeters: number | null;
  status: MilestoneStatus;
  reviewNotes: string | null;
  submissionCount: number;
  maxResubmissions: number | null;
}

async function signWorkerOwnPaths(
  paths: string[]
): Promise<Map<string, string | null>> {
  const signedMap = new Map<string, string | null>();
  if (paths.length === 0) return signedMap;

  try {
    const admin = createAdminSupabaseClient();
    const results = await Promise.all(
      paths.map(async (storagePath) => {
        try {
          const { data } = await admin.storage
            .from("evidence")
            .createSignedUrl(storagePath, WORKER_SIGNED_URL_TTL_SECONDS);
          return [storagePath, data?.signedUrl ?? null] as const;
        } catch {
          return [storagePath, null] as const;
        }
      })
    );
    for (const [p, url] of results) {
      signedMap.set(p, url);
    }
  } catch {
    // Graceful fallback: cards still render without thumbnails if signing fails.
  }

  return signedMap;
}

/**
 * Loads the authenticated Worker's own submission records along with resolved
 * milestone/project/site context and short-lived signed thumbnail URLs.
 * Never exposes private `storage_path` strings to Client Components.
 */
export type AssignedMilestoneMetaInput = {
  milestone_id: string;
  project_name: string;
  title: string;
  site_name: string;
  site_radius_meters: number;
  status: MilestoneStatus;
  submission_count: number;
  review_notes: string | null;
  max_resubmissions: number | null;
};

export async function loadWorkerOwnSubmissions(params: {
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>;
  userId: string;
  workerProjectIds: string[];
  limit?: number;
  signedLimit?: number;
  assignedMilestones?:
    | AssignedMilestoneMetaInput[]
    | Promise<AssignedMilestoneMetaInput[]>;
}): Promise<{ rows: EnrichedWorkerSubmissionRow[]; loadError: boolean }> {
  const {
    supabase,
    userId,
    workerProjectIds,
    limit = 50,
    signedLimit,
    assignedMilestones = [],
  } = params;

  const [{ data: rawData, error: subsError }, resolvedAssignedMilestones] =
    await Promise.all([
      supabase
        .from("submissions")
        .select(
          "id, project_id, milestone_id, attempt_number, storage_path, received_at, captured_at, distance_from_site_meters, gps_accuracy_meters, location_status, duplicate_status, review_status"
        )
        .eq("worker_id", userId)
        .order("received_at", { ascending: false })
        .limit(limit),
      Promise.resolve(assignedMilestones),
    ]);

  if (subsError) {
    console.error("[worker-history:LOAD_SUBMISSIONS_FAILED]", {
      hasError: true,
    });
    return { rows: [], loadError: true };
  }

  const rawRows = (rawData as RawWorkerSubmissionRow[] | null) ?? [];
  const allowedProjectSet = new Set(workerProjectIds);
  const metaMap = new Map<string, MilestoneMeta>();

  for (const m of resolvedAssignedMilestones) {
    metaMap.set(m.milestone_id, {
      title: m.title,
      projectName: m.project_name,
      siteName: m.site_name,
      siteRadiusMeters: Number(m.site_radius_meters),
      status: m.status,
      reviewNotes: m.review_notes,
      submissionCount: Number(m.submission_count ?? 0),
      maxResubmissions:
        m.max_resubmissions !== null ? Number(m.max_resubmissions) : null,
    });
  }

  // Fallback lookup for historical submissions whose assignment was later
  // reassigned or archived after the worker submitted evidence, strictly scoped
  // to projects where this user holds Worker membership.
  const missingMilestoneIds = Array.from(
    new Set(
      rawRows
        .filter((r) => allowedProjectSet.has(r.project_id))
        .map((r) => r.milestone_id)
        .filter((id) => !metaMap.has(id))
    )
  );

  if (missingMilestoneIds.length > 0 && workerProjectIds.length > 0) {
    try {
      const admin = createAdminSupabaseClient();
      const [mRes, polRes] = await Promise.all([
        admin
          .from("milestones")
          .select(
            "id, project_id, title, status, review_notes, submission_count, projects(name), sites(name, radius_meters)"
          )
          .in("id", missingMilestoneIds)
          .in("project_id", workerProjectIds),
        admin
          .from("project_policies")
          .select("project_id, max_resubmissions")
          .in("project_id", workerProjectIds),
      ]);

      const maxResubByProject = new Map<string, number | null>(
        (polRes.data ?? []).map((p) => [
          p.project_id as string,
          p.max_resubmissions !== null ? Number(p.max_resubmissions) : null,
        ])
      );

      for (const row of (mRes.data as Array<{
        id: string;
        project_id: string;
        title: string;
        status: string;
        review_notes: string | null;
        submission_count: number | null;
        projects: { name?: string } | { name?: string }[] | null;
        sites:
          | { name?: string; radius_meters?: number }
          | { name?: string; radius_meters?: number }[]
          | null;
      }> | null) ?? []) {
        const projObj = Array.isArray(row.projects)
          ? row.projects[0]
          : row.projects;
        const siteObj = Array.isArray(row.sites) ? row.sites[0] : row.sites;
        metaMap.set(row.id, {
          title: row.title,
          projectName: projObj?.name ?? "Project",
          siteName: siteObj?.name ?? "Site",
          siteRadiusMeters:
            siteObj?.radius_meters !== undefined && siteObj?.radius_meters !== null
              ? Number(siteObj.radius_meters)
              : null,
          status: (row.status as MilestoneStatus) ?? "pending",
          reviewNotes: row.review_notes,
          submissionCount: Number(row.submission_count ?? 0),
          maxResubmissions: maxResubByProject.get(row.project_id) ?? null,
        });
      }
    } catch {
      // Safe fallback to generic labels if metadata resolution fails
    }
  }

  const allUniquePaths = Array.from(
    new Set(
      rawRows
        .map((r) => r.storage_path)
        .filter((p): p is string => Boolean(p))
    )
  );
  const uniquePaths =
    typeof signedLimit === "number"
      ? allUniquePaths.slice(0, Math.max(0, signedLimit))
      : allUniquePaths;
  const rejectedSubIds = rawRows
    .filter((r) => r.review_status === "rejected" && allowedProjectSet.has(r.project_id))
    .map((r) => r.id);

  const loadRejectionReasons = async (): Promise<Map<string, string | null>> => {
    const map = new Map<string, string | null>();
    if (rejectedSubIds.length === 0) return map;
    try {
      const admin = createAdminSupabaseClient();
      const { data: histRows } = await admin
        .from("milestone_status_history")
        .select("submission_id, reason, created_at")
        .in("submission_id", rejectedSubIds)
        .eq("new_status", "rejected")
        .order("created_at", { ascending: false });
      for (const h of histRows ?? []) {
        const sid = String(h.submission_id);
        if (!map.has(sid)) {
          map.set(
            sid,
            typeof h.reason === "string" ? sanitizeWorkerRetakeNote(h.reason) : null
          );
        }
      }
    } catch {
      // Fallback to milestone review_notes if history query fails
    }
    return map;
  };

  const [signedUrls, rejectionReasonsBySubId] = await Promise.all([
    signWorkerOwnPaths(uniquePaths),
    loadRejectionReasons(),
  ]);

  const enriched: EnrichedWorkerSubmissionRow[] = rawRows.map((s) => {
    const meta = metaMap.get(s.milestone_id);
    const revStatus =
      (s.review_status as SubmissionReviewStatus | null) ?? "pending_review";
    const subReason = rejectionReasonsBySubId.get(s.id);
    const fallbackMilestoneReason =
      revStatus === "rejected" || meta?.status === "rejected"
        ? sanitizeWorkerRetakeNote(meta?.reviewNotes)
        : null;
    return {
      id: s.id,
      milestoneId: s.milestone_id,
      milestoneTitle: meta?.title ?? "Assigned Task",
      projectName: meta?.projectName ?? "Assigned Project",
      siteName: meta?.siteName ?? "Site",
      siteRadiusMeters: meta?.siteRadiusMeters ?? null,
      milestoneStatus: meta?.status ?? "pending",
      retakeNote:
        revStatus === "rejected"
          ? subReason !== undefined
            ? subReason
            : fallbackMilestoneReason
          : fallbackMilestoneReason,
      submissionCount: meta?.submissionCount ?? 1,
      maxResubmissions: meta?.maxResubmissions ?? null,
      attemptNumber: Number(s.attempt_number),
      receivedAt: s.received_at,
      capturedAt: s.captured_at,
      distanceMeters:
        s.distance_from_site_meters !== null
          ? Number(s.distance_from_site_meters)
          : null,
      gpsAccuracyMeters:
        s.gps_accuracy_meters !== null ? Number(s.gps_accuracy_meters) : null,
      locationStatus: (s.location_status as LocationStatus) ?? "unavailable",
      duplicateStatus: (s.duplicate_status as DuplicateStatus) ?? "none",
      reviewStatus: revStatus,
      signedImageUrl: s.storage_path
        ? signedUrls.get(s.storage_path) ?? null
        : null,
    };
  });

  return { rows: enriched, loadError: false };
}
