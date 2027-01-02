import type { AiEvidenceSummary } from "./ai-evidence";
import { hammingToSimilarityPercent } from "./phash";
import type {
  DuplicateCheckScope,
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "./types";

export interface ReviewFilterOption {
  id: string;
  label: string;
  projectId?: string;
  siteId?: string;
}

export interface ManagerReviewQueueItem {
  submissionId: string;
  shortCode: string;
  attemptNumber: number;
  projectId: string;
  projectName: string;
  projectCode: string | null;
  siteId: string;
  siteName: string;
  milestoneId: string;
  milestoneTitle: string;
  milestoneDueAt: string;
  milestoneStatus: MilestoneStatus;
  workerId: string;
  workerName: string;
  workerEmail: string;
  locationStatus: LocationStatus;
  distanceFromSiteMeters: number | null;
  siteRadiusMeters: number;
  gpsAccuracyMeters: number | null;
  duplicateStatus: DuplicateStatus;
  duplicateHammingDistance: number | null;
  duplicateSimilarityPercent: number | null;
  systemVerificationStatus: SystemVerificationStatus;
  reviewStatus: SubmissionReviewStatus;
  capturedAt: string | null;
  receivedAt: string;
}

export interface ManagerReviewQueuePayload {
  items: ManagerReviewQueueItem[];
  counts: {
    total: number;
    pendingReview: number;
    approved: number;
    rejected: number;
    superseded: number;
    verificationFailed: number;
    verificationNeedsAttention: number;
    similarityFlagged: number;
  };
  filters: {
    projects: ReviewFilterOption[];
    sites: ReviewFilterOption[];
    milestones: ReviewFilterOption[];
  };
}

export interface DuplicateMatchDetail {
  matchedSubmissionId: string | null;
  sameProject: boolean;
  crossProjectRedacted: boolean;
  projectName: string | null;
  siteName: string | null;
  milestoneTitle: string | null;
  workerName: string | null;
  receivedAt: string | null;
  signedImageUrl: string | null;
  hammingDistance: number | null;
  similarityPercent: number | null;
}

export interface MilestoneAttemptSummary {
  submissionId: string;
  shortCode: string;
  attemptNumber: number;
  reviewStatus: SubmissionReviewStatus;
  systemVerificationStatus: SystemVerificationStatus;
  duplicateStatus: DuplicateStatus;
  locationStatus: LocationStatus;
  receivedAt: string;
}

export interface AuditHistoryEntry {
  id: string;
  submissionId: string | null;
  oldStatus: string | null;
  newStatus: string;
  actorId: string;
  actorName: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ManagerSubmissionDetail {
  submissionId: string;
  shortCode: string;
  attemptNumber: number;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  fileSizeBytes: number;
  imageWidth: number;
  imageHeight: number;
  signedImageUrl: string | null;
  signedUrlExpiresInSeconds: number;
  signedUrlError: string | null;
  project: {
    id: string;
    name: string;
    code: string | null;
  };
  site: {
    id: string;
    name: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    radiusMeters: number;
    timezone: string;
  };
  milestone: {
    id: string;
    title: string;
    description: string | null;
    dueAt: string;
    status: MilestoneStatus;
    submissionCount: number;
    reviewedByName: string | null;
    reviewedAt: string | null;
    reviewNotes: string | null;
  };
  worker: {
    id: string;
    fullName: string;
    email: string;
  };
  telemetry: {
    capturedAt: string | null;
    receivedAt: string;
    capturedLatitude: number | null;
    capturedLongitude: number | null;
    gpsAccuracyMeters: number | null;
    distanceFromSiteMeters: number | null;
    locationStatus: LocationStatus;
  };
  integrity: {
    sha256: string;
    phashHex: string | null;
    phashVersion: string;
    duplicateStatus: DuplicateStatus;
    duplicateHammingDistance: number | null;
    duplicateSimilarityPercent: number | null;
    duplicateCheckScope: DuplicateCheckScope;
    configuredPhashThreshold: number | null;
    duplicateNotice: {
      tone: "verified" | "warning" | "danger";
      headline: string;
      body: string;
    };
    matchedEvidence: DuplicateMatchDetail | null;
  };
  systemVerificationStatus: SystemVerificationStatus;
  reviewStatus: SubmissionReviewStatus;
  workerNotes: string | null;
  policy: {
    allowManagerSelfApproval: boolean;
    selfApprovalBlocked: boolean;
    canDecide: boolean;
    decisionDisabledReason: string | null;
  };
  attempts: MilestoneAttemptSummary[];
  auditHistory: AuditHistoryEntry[];
  aiEvidence?: AiEvidenceSummary;
}

export interface ManagerDecisionResult {
  milestone_id: string;
  submission_id: string;
  attempt_number?: number;
  old_status: MilestoneStatus;
  new_status: "approved" | "rejected";
  review_status?: "approved" | "rejected";
  reason: string | null;
  reviewed_by: string;
  reviewed_at: string;
}

export function formatSubmissionCode(submissionId: string): string {
  return `EV-${submissionId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

export function canManagerDecideSubmission(params: {
  milestoneStatus: MilestoneStatus;
  submissionReviewStatus: SubmissionReviewStatus;
  actorId: string;
  workerId: string;
  allowManagerSelfApproval: boolean;
}): {
  canDecide: boolean;
  selfApprovalBlocked: boolean;
  reason: string | null;
} {
  const {
    milestoneStatus,
    submissionReviewStatus,
    actorId,
    workerId,
    allowManagerSelfApproval,
  } = params;

  if (submissionReviewStatus === "approved") {
    return {
      canDecide: false,
      selfApprovalBlocked: false,
      reason: "This evidence submission has already been approved and locked.",
    };
  }

  if (submissionReviewStatus === "rejected") {
    return {
      canDecide: false,
      selfApprovalBlocked: false,
      reason:
        "This evidence submission was rejected. Its history and rejection reason are permanently preserved.",
    };
  }

  if (submissionReviewStatus === "superseded") {
    return {
      canDecide: false,
      selfApprovalBlocked: false,
      reason:
        "This submission attempt was superseded by a newer worker submission.",
    };
  }

  if (milestoneStatus !== "submitted") {
    return {
      canDecide: false,
      selfApprovalBlocked: false,
      reason: `Milestone is currently "${milestoneStatus}" and is not awaiting a review decision.`,
    };
  }

  if (!allowManagerSelfApproval && actorId === workerId) {
    return {
      canDecide: false,
      selfApprovalBlocked: true,
      reason:
        "Self-review is disabled by project policy. Another authorized project manager must review your submission.",
    };
  }

  return {
    canDecide: true,
    selfApprovalBlocked: false,
    reason: null,
  };
}

/**
 * Produces clear, honest, non-accusatory messaging for duplicate/similarity signals.
 * Never automatically labels perceptual similarity as confirmed fraud.
 */
export function describeDuplicateEvidenceNotice(params: {
  duplicateStatus: DuplicateStatus;
  hammingDistance: number | null;
  configuredThreshold: number | null;
}): {
  tone: "verified" | "warning" | "danger";
  headline: string;
  body: string;
} {
  const { duplicateStatus, hammingDistance, configuredThreshold } = params;

  if (duplicateStatus === "exact_match") {
    return {
      tone: "danger",
      headline: "Exact Duplicate Photo Detected",
      body: "This file matches an earlier submission byte for byte. Confirm whether the same photograph was accidentally uploaded again before deciding.",
    };
  }

  if (duplicateStatus === "similar_match") {
    const similarityPercent =
      hammingDistance !== null
        ? hammingToSimilarityPercent(hammingDistance)
        : null;
    const metricSummary =
      similarityPercent !== null
        ? `${similarityPercent}% visual match`
        : "Similar photo detected";

    return {
      tone: "warning",
      headline: `Similar Photo Alert (${metricSummary})`,
      body: "Visual similarity requires human Manager review and is not an automatic fraud determination. Repeated structures or similar camera angles can trigger this alert.",
    };
  }

  if (configuredThreshold === null) {
    return {
      tone: "verified",
      headline: "No Exact Duplicate Found",
      body: "No duplicate photo upload was detected. Similar-photo alerts activate once a visual similarity threshold is confirmed in project settings.",
    };
  }

  return {
    tone: "verified",
    headline: "No Duplicate or Similar Photo Alert",
    body: "Checked for exact duplicates and visually similar angles within the configured project settings.",
  };
}

export function buildDecisionRequestHashPayload(params: {
  submissionId: string;
  milestoneId: string;
  decision: "approved" | "rejected";
  reason: string;
}): string {
  return JSON.stringify({
    submissionId: params.submissionId,
    milestoneId: params.milestoneId,
    decision: params.decision,
    reason: params.reason.trim(),
  });
}
