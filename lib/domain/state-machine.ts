import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  ProjectPolicy,
  SystemVerificationStatus,
} from "./types";

/**
 * Strictly separates automated system verification from human manager approval:
 * - Exact SHA-256 duplicates or out-of-radius GPS => "failed"
 * - Perceptual visual similarity or borderline/low-accuracy/unavailable GPS => "needs_review"
 * - Inside geofence + no reuse flags => "passed" (NEVER auto-approves the milestone!)
 */
export function deriveSystemVerificationStatus(params: {
  locationStatus: LocationStatus;
  duplicateStatus: DuplicateStatus;
}): SystemVerificationStatus {
  const { locationStatus, duplicateStatus } = params;
  if (duplicateStatus === "exact_match" || locationStatus === "outside") {
    return "failed";
  }
  if (
    duplicateStatus === "similar_match" ||
    locationStatus === "borderline" ||
    locationStatus === "poor_accuracy" ||
    locationStatus === "unavailable" ||
    locationStatus === "manual_review"
  ) {
    return "needs_review";
  }
  return "passed";
}

const ALLOWED_TRANSITIONS: Record<MilestoneStatus, readonly MilestoneStatus[]> = {
  pending: ["submitted"],
  submitted: ["approved", "rejected"],
  rejected: ["submitted"],
  approved: [],
};

export function canTransitionMilestone(
  from: MilestoneStatus,
  to: MilestoneStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function getAllowedNextStates(
  current: MilestoneStatus
): readonly MilestoneStatus[] {
  return ALLOWED_TRANSITIONS[current];
}

export interface ResubmissionCheck {
  allowed: boolean;
  reason?: string;
}

/**
 * Evaluates whether a worker may submit (or resubmit) evidence for a milestone
 * without inventing an unconfirmed max_resubmissions cap.
 */
export function canSubmitForMilestone(params: {
  status: MilestoneStatus;
  submissionCount: number;
  maxResubmissions: number | null;
}): ResubmissionCheck {
  const { status, submissionCount, maxResubmissions } = params;

  if (status === "approved") {
    return {
      allowed: false,
      reason: "This milestone is already approved and locked.",
    };
  }

  if (status === "submitted") {
    return {
      allowed: false,
      reason: "An evidence submission is already pending manager review.",
    };
  }

  if (status === "rejected" && maxResubmissions !== null) {
    // First attempt is submission #1; resubmissions are attempts beyond #1.
    const priorResubmissions = Math.max(0, submissionCount - 1);
    if (priorResubmissions >= maxResubmissions) {
      return {
        allowed: false,
        reason: `Maximum resubmission limit (${maxResubmissions}) reached for this project policy.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Safe default policy factory: keeps all unconfirmed business rules NULL
 * and keeps penalty enforcement explicitly disabled until team confirmation.
 */
export function createSafeDefaultPolicy(projectId: string): ProjectPolicy {
  return {
    project_id: projectId,
    penalty_enforcement_enabled: false,
    penalty_currency: null,
    penalty_rate_per_day: null,
    penalty_max_cap: null,
    penalty_binding: false,
    rain_weather_variable: null,
    rain_threshold_mm: null,
    weather_archive_lag_policy: "manual_review",
    deadline_day_mode: null,
    grace_period_hours: null,
    resubmission_clock_policy: null,
    max_resubmissions: null,
    max_photos_per_submission: 1,
    default_site_radius_meters: null,
    max_acceptable_gps_accuracy_meters: null,
    gps_borderline_band_meters: null,
    duplicate_check_scope: "project",
    phash_hamming_threshold: null,
    allow_manager_self_approval: false,
    client_can_view_gps: false,
    client_can_view_duplicate_flags: false,
    client_can_view_penalties: false,
    client_can_comment: false,
    retention_days: null,
  };
}

/**
 * Checks whether all required rules are configured before penalty enforcement
 * can be turned on for a project.
 */
export function getMissingPenaltyRuleFields(policy: ProjectPolicy): string[] {
  const missing: string[] = [];
  if (!policy.penalty_currency) missing.push("penalty_currency");
  if (policy.penalty_rate_per_day === null) missing.push("penalty_rate_per_day");
  if (!policy.rain_weather_variable) missing.push("rain_weather_variable");
  if (policy.rain_threshold_mm === null) missing.push("rain_threshold_mm");
  if (!policy.deadline_day_mode) missing.push("deadline_day_mode");
  if (!policy.resubmission_clock_policy) missing.push("resubmission_clock_policy");
  return missing;
}

const PENALTY_RULE_FIELD_LABELS: Record<string, string> = {
  penalty_currency: "Penalty currency",
  penalty_rate_per_day: "Daily penalty rate",
  rain_weather_variable: "Rain measurement rule",
  rain_threshold_mm: "Rain threshold (mm)",
  deadline_day_mode: "Deadline counting mode",
  resubmission_clock_policy: "Resubmission clock rule",
};

/**
 * Formats an internal penalty rule column key as a plain-English label for the UI.
 */
export function formatPenaltyRuleFieldLabel(field: string): string {
  return PENALTY_RULE_FIELD_LABELS[field] ?? field;
}
