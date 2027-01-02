import "server-only";

import { cache } from "react";
import crypto from "node:crypto";
import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import {
  hammingToSimilarityPercent,
  phashToHex,
} from "@/lib/domain/phash";
import {
  buildDecisionRequestHashPayload,
  canManagerDecideSubmission,
  describeDuplicateEvidenceNotice,
  formatSubmissionCode,
  type AuditHistoryEntry,
  type DuplicateMatchDetail,
  type ManagerDecisionResult,
  type ManagerReviewQueueItem,
  type ManagerReviewQueuePayload,
  type ManagerSubmissionDetail,
  type MilestoneAttemptSummary,
} from "@/lib/domain/reviews";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type {
  DuplicateCheckScope,
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import { getSubmissionAiEvidenceSummary } from "@/lib/server/ai-evidence";
import {
  getUserProjectMemberships,
  verifyProjectRole,
} from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Short-lived private Supabase Storage signed URL lifetime (2 minutes). */
export const SIGNED_EVIDENCE_URL_TTL_SECONDS = 120;

const uuidSchema = z.string().uuid();

export interface ReviewQueueFilters {
  projectId?: string;
  siteId?: string;
  milestoneId?: string;
  reviewStatus?: "all" | SubmissionReviewStatus;
  verificationStatus?: "all" | SystemVerificationStatus;
  duplicateStatus?: "all" | DuplicateStatus;
}

export type ManagerQueueAccessResult =
  | { ok: true; data: ManagerReviewQueuePayload }
  | { ok: false; status: 403 | 500; code: string; message: string };

export type ManagerSubmissionDetailResult =
  | { ok: true; data: ManagerSubmissionDetail }
  | { ok: false; status: 400 | 403 | 404 | 500; code: string; message: string };

export type ManagerDecisionOutcome =
  | {
      ok: true;
      status: number;
      replayed: boolean;
      data: ManagerDecisionResult;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      details?: Record<string, unknown>;
    };

function safePhashToHex(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  try {
    return phashToHex(BigInt(String(raw)));
  } catch {
    return null;
  }
}

/**
 * Lightweight per-request pending review badge count for Manager pages.
 * Runs a single HEAD count query instead of loading the full review queue.
 */
export const getManagerPendingReviewCount = cache(
  async (userId: string): Promise<number> => {
    const memberships = await getUserProjectMemberships(userId);
    const managerProjectIds = memberships
      .filter((m) => m.role === "manager")
      .map((m) => m.project_id);

    if (managerProjectIds.length === 0) {
      return 0;
    }

    const supabase = await createServerSupabaseClient();
    const { count, error } = await supabase
      .from("milestones")
      .select("id", { count: "exact", head: true })
      .in("project_id", managerProjectIds)
      .eq("status", "submitted");

    if (error || typeof count !== "number") {
      return 0;
    }

    return count;
  }
);

/**
 * Loads the manager's authorized review queue using RLS-scoped queries.
 * Strictly limits all projects, sites, milestones, and submissions to projects
 * where the authenticated user holds the `manager` role.
 * NEVER selects or returns private `storage_path` strings.
 */
export async function getManagerReviewQueue(
  userId: string,
  filters: ReviewQueueFilters = {},
  options?: { allowAdminEmpty?: boolean }
): Promise<ManagerQueueAccessResult> {
  const memberships = await getUserProjectMemberships(userId);
  const managerProjectIds = memberships
    .filter((m) => m.role === "manager")
    .map((m) => m.project_id);

  // Require actual manager membership (or explicit admin empty-workspace allowance)
  if (managerProjectIds.length === 0 && !options?.allowAdminEmpty) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can access the evidence review queue.",
    };
  }

  // Explicitly block requesting a projectId the manager does not manage (IDOR guard)
  if (filters.projectId && !managerProjectIds.includes(filters.projectId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_PROJECT",
      message: "You are not authorized to view review submissions for that project.",
    };
  }

  if (managerProjectIds.length === 0) {
    return {
      ok: true,
      data: {
        items: [],
        counts: {
          total: 0,
          pendingReview: 0,
          approved: 0,
          rejected: 0,
          superseded: 0,
          verificationFailed: 0,
          verificationNeedsAttention: 0,
          similarityFlagged: 0,
        },
        filters: { projects: [], sites: [], milestones: [] },
      },
    };
  }

  const targetProjectIds = filters.projectId
    ? [filters.projectId]
    : managerProjectIds;

  const supabase = await createServerSupabaseClient();

  const [projectsRes, sitesRes, milestonesRes, submissionsRes] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, code")
      .in("id", managerProjectIds)
      .order("name", { ascending: true }),
    supabase
      .from("sites")
      .select("id, project_id, name, radius_meters")
      .in("project_id", managerProjectIds)
      .order("name", { ascending: true }),
    supabase
      .from("milestones")
      .select("id, project_id, site_id, title, due_at, status")
      .in("project_id", managerProjectIds)
      .order("due_at", { ascending: true }),
    (() => {
      let query = supabase
        .from("submissions")
        .select(
          "id, project_id, milestone_id, worker_id, attempt_number, captured_at, received_at, gps_accuracy_meters, distance_from_site_meters, location_status, duplicate_status, duplicate_hamming_distance, review_status"
        )
        .in("project_id", targetProjectIds)
        .order("received_at", { ascending: false })
        .limit(200);

      if (filters.milestoneId) {
        query = query.eq("milestone_id", filters.milestoneId);
      }
      if (filters.reviewStatus && filters.reviewStatus !== "all") {
        query = query.eq("review_status", filters.reviewStatus);
      }
      if (filters.duplicateStatus && filters.duplicateStatus !== "all") {
        query = query.eq("duplicate_status", filters.duplicateStatus);
      }
      return query;
    })(),
  ]);

  const queueLoadError =
    submissionsRes.error ??
    milestonesRes.error ??
    sitesRes.error ??
    projectsRes.error;
  if (queueLoadError) {
    console.error("[reviews:QUEUE_LOAD_FAILED]", queueLoadError);
    const { safeMessage } = sanitizeDatabaseError(
      queueLoadError,
      "Unable to load the evidence review queue right now."
    );
    return {
      ok: false,
      status: 500,
      code: "QUEUE_LOAD_FAILED",
      message: safeMessage,
    };
  }

  const projectsList = projectsRes.data ?? [];
  const sitesList = sitesRes.data ?? [];
  const milestonesList = milestonesRes.data ?? [];
  const rawSubmissions = submissionsRes.data ?? [];

  const workerIds = Array.from(
    new Set(rawSubmissions.map((s) => s.worker_id as string))
  );
  const { data: profiles } =
    workerIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", workerIds)
      : { data: [] };

  const projectMap = new Map(projectsList.map((p) => [p.id as string, p]));
  const siteMap = new Map(sitesList.map((s) => [s.id as string, s]));
  const milestoneMap = new Map(milestonesList.map((m) => [m.id as string, m]));
  const profileMap = new Map(
    (profiles ?? []).map((p) => [
      p.id as string,
      { fullName: p.full_name as string, email: p.email as string },
    ])
  );

  const allItems: ManagerReviewQueueItem[] = [];
  for (const s of rawSubmissions) {
    const milestone = milestoneMap.get(s.milestone_id as string);
    if (!milestone) continue;
    if (filters.siteId && milestone.site_id !== filters.siteId) continue;

    const project = projectMap.get(s.project_id as string);
    const site = siteMap.get(milestone.site_id as string);
    const worker = profileMap.get(s.worker_id as string);

    const locationStatus = s.location_status as LocationStatus;
    const duplicateStatus = s.duplicate_status as DuplicateStatus;
    const systemVerificationStatus = deriveSystemVerificationStatus({
      locationStatus,
      duplicateStatus,
    });

    if (
      filters.verificationStatus &&
      filters.verificationStatus !== "all" &&
      systemVerificationStatus !== filters.verificationStatus
    ) {
      continue;
    }

    const hamming =
      s.duplicate_hamming_distance !== null &&
      s.duplicate_hamming_distance !== undefined
        ? Number(s.duplicate_hamming_distance)
        : null;

    allItems.push({
      submissionId: s.id as string,
      shortCode: formatSubmissionCode(s.id as string),
      attemptNumber: Number(s.attempt_number),
      projectId: s.project_id as string,
      projectName: (project?.name as string) ?? "Project",
      projectCode: (project?.code as string | null) ?? null,
      siteId: milestone.site_id as string,
      siteName: (site?.name as string) ?? "Site",
      milestoneId: milestone.id as string,
      milestoneTitle: milestone.title as string,
      milestoneDueAt: milestone.due_at as string,
      milestoneStatus: milestone.status as MilestoneStatus,
      workerId: s.worker_id as string,
      workerName: worker?.fullName ?? "Assigned Worker",
      workerEmail: worker?.email ?? "",
      locationStatus,
      distanceFromSiteMeters:
        s.distance_from_site_meters !== null &&
        s.distance_from_site_meters !== undefined
          ? Number(s.distance_from_site_meters)
          : null,
      siteRadiusMeters: site ? Number(site.radius_meters) : 0,
      gpsAccuracyMeters:
        s.gps_accuracy_meters !== null && s.gps_accuracy_meters !== undefined
          ? Number(s.gps_accuracy_meters)
          : null,
      duplicateStatus,
      duplicateHammingDistance: hamming,
      duplicateSimilarityPercent:
        hamming !== null ? hammingToSimilarityPercent(hamming) : null,
      systemVerificationStatus,
      reviewStatus: s.review_status as SubmissionReviewStatus,
      capturedAt: (s.captured_at as string | null) ?? null,
      receivedAt: s.received_at as string,
    });
  }

  return {
    ok: true,
    data: {
      items: allItems,
      counts: {
        total: allItems.length,
        pendingReview: allItems.filter((i) => i.reviewStatus === "pending_review")
          .length,
        approved: allItems.filter((i) => i.reviewStatus === "approved").length,
        rejected: allItems.filter((i) => i.reviewStatus === "rejected").length,
        superseded: allItems.filter((i) => i.reviewStatus === "superseded")
          .length,
        verificationFailed: allItems.filter(
          (i) => i.systemVerificationStatus === "failed"
        ).length,
        verificationNeedsAttention: allItems.filter(
          (i) => i.systemVerificationStatus !== "passed"
        ).length,
        similarityFlagged: allItems.filter(
          (i) => i.duplicateStatus === "similar_match"
        ).length,
      },
      filters: {
        projects: projectsList.map((p) => ({
          id: p.id as string,
          label: p.code ? `${p.name} (${p.code})` : (p.name as string),
        })),
        sites: sitesList.map((s) => ({
          id: s.id as string,
          label: s.name as string,
          projectId: s.project_id as string,
        })),
        milestones: milestonesList.map((m) => ({
          id: m.id as string,
          label: m.title as string,
          projectId: m.project_id as string,
          siteId: m.site_id as string,
        })),
      },
    },
  };
}

/**
 * Loads full submission telemetry, PostGIS coordinates, short-lived signed Storage URL,
 * duplicate reference comparison (authorized-project-only), and immutable audit history.
 *
 * Security invariants:
 * - Strictly requires `manager` role in the submission's specific project.
 * - Never leaks private `storage_path` strings or cross-project data to the client.
 * - Mints short-lived signed URLs (120s) ONLY after project-manager verification succeeds.
 */
export async function getManagerSubmissionDetail(
  userId: string,
  submissionId: string
): Promise<ManagerSubmissionDetailResult> {
  if (!uuidSchema.safeParse(submissionId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SUBMISSION_ID",
      message: "Invalid submission identifier.",
    };
  }

  const admin = createAdminSupabaseClient();

  // Look up minimal authorization metadata first to distinguish 404 vs 403 cleanly
  // without leaking any submission details to unauthorized callers.
  const { data: authCheckRow, error: lookupErr } = await admin
    .from("submissions")
    .select("id, project_id, milestone_id, storage_path, duplicate_match_submission_id")
    .eq("id", submissionId)
    .maybeSingle();

  if (lookupErr) {
    console.error("[reviews:LOOKUP_FAILED]", {
      code: lookupErr.code,
      message: lookupErr.message,
      hint: lookupErr.hint,
    });
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Failed to verify submission access.",
    };
  }

  if (!authCheckRow) {
    return {
      ok: false,
      status: 404,
      code: "SUBMISSION_NOT_FOUND",
      message: "Evidence submission not found.",
    };
  }

  // Enforce strict server-side project-manager authorization before reading or signing anything
  const role = await verifyProjectRole(authCheckRow.project_id as string, userId, [
    "manager",
  ]);
  if (!role) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "You are not authorized to inspect evidence for this project.",
    };
  }

  // Use RLS-scoped server client for all domain reads
  const supabase = await createServerSupabaseClient();

  const [
    submissionRes,
    projectRes,
    policyRes,
    milestoneRes,
    attemptsRes,
    historyRes,
    coordsRes,
    aiEvidence,
  ] = await Promise.all([
    supabase
      .from("submissions")
      .select(
        "id, project_id, milestone_id, worker_id, attempt_number, mime_type, file_size_bytes, image_width, image_height, captured_at, received_at, gps_accuracy_meters, distance_from_site_meters, location_status, sha256, phash, phash_version, duplicate_status, duplicate_match_submission_id, duplicate_hamming_distance, review_status, worker_notes"
      )
      .eq("id", submissionId)
      .maybeSingle(),
    supabase
      .from("projects")
      .select("id, name, code")
      .eq("id", authCheckRow.project_id)
      .maybeSingle(),
    supabase
      .from("project_policies")
      .select(
        "allow_manager_self_approval, duplicate_check_scope, phash_hamming_threshold"
      )
      .eq("project_id", authCheckRow.project_id)
      .maybeSingle(),
    supabase
      .from("milestones")
      .select(
        "id, project_id, site_id, title, description, due_at, status, submission_count, reviewed_by, reviewed_at, review_notes"
      )
      .eq("id", authCheckRow.milestone_id)
      .maybeSingle(),
    supabase
      .from("submissions")
      .select(
        "id, attempt_number, review_status, duplicate_status, location_status, received_at"
      )
      .eq("milestone_id", authCheckRow.milestone_id)
      .order("attempt_number", { ascending: false }),
    supabase
      .from("milestone_status_history")
      .select(
        "id, submission_id, old_status, new_status, actor_id, reason, metadata, created_at"
      )
      .eq("milestone_id", authCheckRow.milestone_id)
      .order("created_at", { ascending: false }),
    admin.rpc("get_submission_coordinates", { p_submission_id: submissionId }),
    getSubmissionAiEvidenceSummary({ submissionId }),
  ]);

  if (submissionRes.error || !submissionRes.data || !milestoneRes.data) {
    const detailError = submissionRes.error ?? milestoneRes.error;
    if (detailError) {
      console.error("[reviews:DETAIL_LOAD_FAILED]", detailError);
    }
    const { safeMessage } = sanitizeDatabaseError(
      detailError,
      "Unable to load evidence detail right now."
    );
    return {
      ok: false,
      status: 500,
      code: "DETAIL_LOAD_FAILED",
      message: safeMessage,
    };
  }

  const sub = submissionRes.data;
  const milestone = milestoneRes.data;
  const project = projectRes.data;
  const policy = policyRes.data;
  const historyRows = historyRes.data ?? [];

  const { data: siteRow } = await supabase
    .from("sites")
    .select("id, name, address, radius_meters, timezone")
    .eq("id", milestone.site_id)
    .maybeSingle();

  // Resolve worker, reviewer, and audit-history actor display names within RLS scope
  const actorIds = Array.from(
    new Set(
      [
        sub.worker_id as string,
        milestone.reviewed_by as string | null,
        ...historyRows.map((h) => h.actor_id as string),
      ].filter((id): id is string => Boolean(id))
    )
  );
  const { data: profileRows } =
    actorIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", actorIds)
      : { data: [] };

  const profileById = new Map(
    (profileRows ?? []).map((p) => [
      p.id as string,
      { fullName: p.full_name as string, email: p.email as string },
    ])
  );

  // Mint short-lived signed Storage URL ONLY after project-manager verification
  let signedImageUrl: string | null = null;
  let signedUrlError: string | null = null;
  const { data: signedData, error: signErr } = await admin.storage
    .from("evidence")
    .createSignedUrl(
      authCheckRow.storage_path as string,
      SIGNED_EVIDENCE_URL_TTL_SECONDS
    );

  if (signErr || !signedData?.signedUrl) {
    if (signErr) {
      console.error("[reviews:SIGN_URL_FAILED]", signErr);
    }
    signedUrlError =
      "Unable to generate a short-lived signed image link right now.";
  } else {
    signedImageUrl = signedData.signedUrl;
  }

  // Safely resolve matched duplicate submission ONLY if manager is authorized for its project
  let matchedEvidence: DuplicateMatchDetail | null = null;
  const dupHamming =
    sub.duplicate_hamming_distance !== null &&
    sub.duplicate_hamming_distance !== undefined
      ? Number(sub.duplicate_hamming_distance)
      : null;
  const dupSimilarityPercent =
    dupHamming !== null ? hammingToSimilarityPercent(dupHamming) : null;

  if (sub.duplicate_match_submission_id) {
    const matchedId = sub.duplicate_match_submission_id as string;
    const { data: matchedSub } = await admin
      .from("submissions")
      .select("id, project_id, milestone_id, worker_id, storage_path, received_at")
      .eq("id", matchedId)
      .maybeSingle();

    if (matchedSub) {
      const sameProject = matchedSub.project_id === sub.project_id;
      const canInspectMatched = sameProject
        ? true
        : Boolean(
            await verifyProjectRole(matchedSub.project_id as string, userId, [
              "manager",
            ])
          );

      if (canInspectMatched) {
        const [mProjRes, mMileRes, mWorkerRes, mSignRes] = await Promise.all([
          admin
            .from("projects")
            .select("name")
            .eq("id", matchedSub.project_id)
            .maybeSingle(),
          admin
            .from("milestones")
            .select("title, site_id")
            .eq("id", matchedSub.milestone_id)
            .maybeSingle(),
          admin
            .from("profiles")
            .select("full_name")
            .eq("id", matchedSub.worker_id)
            .maybeSingle(),
          admin.storage
            .from("evidence")
            .createSignedUrl(
              matchedSub.storage_path as string,
              SIGNED_EVIDENCE_URL_TTL_SECONDS
            ),
        ]);

        const mSiteRes = mMileRes.data?.site_id
          ? await admin
              .from("sites")
              .select("name")
              .eq("id", mMileRes.data.site_id)
              .maybeSingle()
          : { data: null };

        matchedEvidence = {
          matchedSubmissionId: matchedSub.id as string,
          sameProject,
          crossProjectRedacted: false,
          projectName: (mProjRes.data?.name as string) ?? null,
          siteName: (mSiteRes.data?.name as string) ?? null,
          milestoneTitle: (mMileRes.data?.title as string) ?? null,
          workerName: (mWorkerRes.data?.full_name as string) ?? null,
          receivedAt: (matchedSub.received_at as string) ?? null,
          signedImageUrl: mSignRes.data?.signedUrl ?? null,
          hammingDistance: dupHamming,
          similarityPercent: dupSimilarityPercent,
        };
      } else {
        // Cross-project privacy boundary: NEVER leak another project's names, worker, or image!
        matchedEvidence = {
          matchedSubmissionId: null,
          sameProject: false,
          crossProjectRedacted: true,
          projectName: null,
          siteName: null,
          milestoneTitle: null,
          workerName: null,
          receivedAt: null,
          signedImageUrl: null,
          hammingDistance: dupHamming,
          similarityPercent: dupSimilarityPercent,
        };
      }
    }
  }

  const coordRow = Array.isArray(coordsRes.data)
    ? coordsRes.data[0]
    : coordsRes.data;

  const locationStatus = sub.location_status as LocationStatus;
  const duplicateStatus = sub.duplicate_status as DuplicateStatus;
  const reviewStatus = sub.review_status as SubmissionReviewStatus;
  const milestoneStatus = milestone.status as MilestoneStatus;
  const systemVerificationStatus = deriveSystemVerificationStatus({
    locationStatus,
    duplicateStatus,
  });

  const allowSelfApproval = Boolean(policy?.allow_manager_self_approval);
  const configuredThreshold =
    policy?.phash_hamming_threshold !== null &&
    policy?.phash_hamming_threshold !== undefined
      ? Number(policy.phash_hamming_threshold)
      : null;

  const decisionEligibility = canManagerDecideSubmission({
    milestoneStatus,
    submissionReviewStatus: reviewStatus,
    actorId: userId,
    workerId: sub.worker_id as string,
    allowManagerSelfApproval: allowSelfApproval,
  });

  const workerProfile = profileById.get(sub.worker_id as string);
  const reviewerProfile = milestone.reviewed_by
    ? profileById.get(milestone.reviewed_by as string)
    : undefined;

  const attempts: MilestoneAttemptSummary[] = (attemptsRes.data ?? []).map((a) => ({
    submissionId: a.id as string,
    shortCode: formatSubmissionCode(a.id as string),
    attemptNumber: Number(a.attempt_number),
    reviewStatus: a.review_status as SubmissionReviewStatus,
    systemVerificationStatus: deriveSystemVerificationStatus({
      locationStatus: a.location_status as LocationStatus,
      duplicateStatus: a.duplicate_status as DuplicateStatus,
    }),
    duplicateStatus: a.duplicate_status as DuplicateStatus,
    locationStatus: a.location_status as LocationStatus,
    receivedAt: a.received_at as string,
  }));

  const auditHistory: AuditHistoryEntry[] = historyRows.map((h) => ({
    id: h.id as string,
    submissionId: (h.submission_id as string | null) ?? null,
    oldStatus: (h.old_status as string | null) ?? null,
    newStatus: h.new_status as string,
    actorId: h.actor_id as string,
    actorName: profileById.get(h.actor_id as string)?.fullName ?? "Team Member",
    reason: (h.reason as string | null) ?? null,
    metadata:
      h.metadata && typeof h.metadata === "object"
        ? (h.metadata as Record<string, unknown>)
        : {},
    createdAt: h.created_at as string,
  }));

  return {
    ok: true,
    data: {
      submissionId: sub.id as string,
      shortCode: formatSubmissionCode(sub.id as string),
      attemptNumber: Number(sub.attempt_number),
      mimeType: sub.mime_type as "image/jpeg" | "image/png" | "image/webp",
      fileSizeBytes: Number(sub.file_size_bytes),
      imageWidth: Number(sub.image_width),
      imageHeight: Number(sub.image_height),
      signedImageUrl,
      signedUrlExpiresInSeconds: SIGNED_EVIDENCE_URL_TTL_SECONDS,
      signedUrlError,
      project: {
        id: sub.project_id as string,
        name: (project?.name as string) ?? "Project",
        code: (project?.code as string | null) ?? null,
      },
      site: {
        id: milestone.site_id as string,
        name: (siteRow?.name as string) ?? "Site",
        address: (siteRow?.address as string | null) ?? null,
        latitude:
          coordRow?.site_latitude !== null && coordRow?.site_latitude !== undefined
            ? Number(coordRow.site_latitude)
            : null,
        longitude:
          coordRow?.site_longitude !== null &&
          coordRow?.site_longitude !== undefined
            ? Number(coordRow.site_longitude)
            : null,
        radiusMeters:
          coordRow?.site_radius_meters !== null &&
          coordRow?.site_radius_meters !== undefined
            ? Number(coordRow.site_radius_meters)
            : siteRow
            ? Number(siteRow.radius_meters)
            : 0,
        timezone:
          (coordRow?.site_timezone as string | undefined) ??
          (siteRow?.timezone as string | undefined) ??
          "UTC",
      },
      milestone: {
        id: milestone.id as string,
        title: milestone.title as string,
        description: (milestone.description as string | null) ?? null,
        dueAt: milestone.due_at as string,
        status: milestoneStatus,
        submissionCount: Number(milestone.submission_count),
        reviewedByName: reviewerProfile?.fullName ?? null,
        reviewedAt: (milestone.reviewed_at as string | null) ?? null,
        reviewNotes: (milestone.review_notes as string | null) ?? null,
      },
      worker: {
        id: sub.worker_id as string,
        fullName: workerProfile?.fullName ?? "Assigned Worker",
        email: workerProfile?.email ?? "",
      },
      telemetry: {
        capturedAt: (sub.captured_at as string | null) ?? null,
        receivedAt: sub.received_at as string,
        capturedLatitude:
          coordRow?.captured_latitude !== null &&
          coordRow?.captured_latitude !== undefined
            ? Number(coordRow.captured_latitude)
            : null,
        capturedLongitude:
          coordRow?.captured_longitude !== null &&
          coordRow?.captured_longitude !== undefined
            ? Number(coordRow.captured_longitude)
            : null,
        gpsAccuracyMeters:
          sub.gps_accuracy_meters !== null &&
          sub.gps_accuracy_meters !== undefined
            ? Number(sub.gps_accuracy_meters)
            : null,
        distanceFromSiteMeters:
          sub.distance_from_site_meters !== null &&
          sub.distance_from_site_meters !== undefined
            ? Number(sub.distance_from_site_meters)
            : null,
        locationStatus,
      },
      integrity: {
        sha256: sub.sha256 as string,
        phashHex: safePhashToHex(sub.phash),
        phashVersion: (sub.phash_version as string) ?? "dct64-v1",
        duplicateStatus,
        duplicateHammingDistance: dupHamming,
        duplicateSimilarityPercent: dupSimilarityPercent,
        duplicateCheckScope:
          ((policy?.duplicate_check_scope as DuplicateCheckScope | undefined) ??
            "project"),
        configuredPhashThreshold: configuredThreshold,
        duplicateNotice: describeDuplicateEvidenceNotice({
          duplicateStatus,
          hammingDistance: dupHamming,
          configuredThreshold,
        }),
        matchedEvidence,
      },
      systemVerificationStatus,
      reviewStatus,
      workerNotes: (sub.worker_notes as string | null) ?? null,
      policy: {
        allowManagerSelfApproval: allowSelfApproval,
        selfApprovalBlocked: decisionEligibility.selfApprovalBlocked,
        canDecide: decisionEligibility.canDecide,
        decisionDisabledReason: decisionEligibility.reason,
      },
      attempts,
      auditHistory,
      aiEvidence,
    },
  };
}

/**
 * Executes an atomic, row-locked Manager approval or rejection via PostgreSQL
 * `public.review_milestone_atomic` (`SELECT ... FOR UPDATE` + idempotency + audit history).
 */
export async function submitManagerReviewDecision(params: {
  actorId: string;
  submissionId: string;
  decision: "approved" | "rejected";
  reason: string;
  idempotencyKey: string;
  expectedMilestoneId?: string;
}): Promise<ManagerDecisionOutcome> {
  const {
    actorId,
    submissionId,
    decision,
    reason,
    idempotencyKey,
    expectedMilestoneId,
  } = params;

  if (!uuidSchema.safeParse(submissionId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SUBMISSION_ID",
      message: "Invalid submission identifier.",
    };
  }

  const trimmedReason = reason.trim();
  if (decision === "rejected" && trimmedReason.length < 3) {
    return {
      ok: false,
      status: 400,
      code: "REJECTION_REASON_REQUIRED",
      message: "A clear rejection reason (at least 3 characters) is required.",
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/manager/reviews/decision",
    limit: 60,
    windowSeconds: 600,
    failClosed: true,
  });

  if (!rate.allowed) {
    return rate.unavailable
      ? {
          ok: false,
          status: 503,
          code: "RATE_LIMIT_UNAVAILABLE",
          message: "Rate-limit check is temporarily unavailable. Please retry shortly.",
        }
      : {
          ok: false,
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many review requests. Wait a moment and try again.",
        };
  }

  const admin = createAdminSupabaseClient();

  // Resolve authoritative project_id & milestone_id from the database (never trust client input!)
  const { data: subRow, error: subErr } = await admin
    .from("submissions")
    .select("id, project_id, milestone_id")
    .eq("id", submissionId)
    .maybeSingle();

  if (subErr) {
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Failed to verify target submission.",
    };
  }

  if (!subRow) {
    return {
      ok: false,
      status: 404,
      code: "SUBMISSION_NOT_FOUND",
      message: "Evidence submission not found.",
    };
  }

  // Server-side project-manager authorization check BEFORE invoking privileged RPC
  const managerRole = await verifyProjectRole(
    subRow.project_id as string,
    actorId,
    ["manager"]
  );
  if (!managerRole) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized managers of this project can review evidence.",
    };
  }

  const authoritativeMilestoneId = subRow.milestone_id as string;
  if (expectedMilestoneId && expectedMilestoneId !== authoritativeMilestoneId) {
    return {
      ok: false,
      status: 400,
      code: "MILESTONE_MISMATCH",
      message: "Submission does not belong to the specified milestone.",
    };
  }

  const requestHash = crypto
    .createHash("sha256")
    .update(
      buildDecisionRequestHashPayload({
        submissionId,
        milestoneId: authoritativeMilestoneId,
        decision,
        reason: trimmedReason,
      })
    )
    .digest("hex");

  const { data: rpcResult, error: rpcErr } = await admin.rpc(
    "review_milestone_atomic",
    {
      p_actor_id: actorId,
      p_milestone_id: authoritativeMilestoneId,
      p_submission_id: submissionId,
      p_decision: decision,
      p_reason: trimmedReason,
      p_idempotency_key: idempotencyKey.trim(),
      p_request_hash: requestHash,
    }
  );

  if (rpcErr) {
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      rpcErr,
      "Unable to record manager review decision right now."
    );
    return {
      ok: false,
      status: isMissingObject ? 503 : 500,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "REVIEW_RPC_FAILED",
      message: safeMessage,
    };
  }

  if (!rpcResult?.ok) {
    const details: Record<string, unknown> = {};
    if (rpcResult?.current_status) {
      details.currentStatus = rpcResult.current_status;
    }
    if (rpcResult?.current_review_status) {
      details.currentReviewStatus = rpcResult.current_review_status;
    }
    return {
      ok: false,
      status: Number(rpcResult?.status ?? 500),
      code: String(rpcResult?.code ?? "REVIEW_DECISION_FAILED"),
      message: String(
        rpcResult?.message ?? "Failed to record manager review decision."
      ),
      ...(Object.keys(details).length > 0 ? { details } : {}),
    };
  }

  return {
    ok: true,
    status: Number(rpcResult.status ?? 200),
    replayed: Boolean(rpcResult.replayed),
    data: rpcResult.data as ManagerDecisionResult,
  };
}
