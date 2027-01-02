import { formatClientPlural } from "@/lib/domain/client-labels";
import { pluralize } from "@/lib/domain/manager-labels";
import type { AiEvidenceSummary } from "@/lib/domain/ai-evidence";
import type { DeterministicProjectSnapshot } from "@/lib/domain/ai-intelligence";
import type {
  ClientProgressSummaryAiResult,
  ClientSafeProjectSnapshot,
} from "@/lib/domain/client-ai";
import type { WorkerPhotoCheckResult } from "@/lib/domain/worker-ai";

export const AI_LIMITATIONS_NOTE =
  "This photo check is a suggested observation only. It does not confirm site location, photo originality, work completion, or worker identity. Review location and repeat-photo checks separately before making your decision.";

export const AI_IMAGE_QUALITY_ISSUES = [
  "blur",
  "low_light",
  "overexposed",
  "glare",
  "obstruction",
  "low_resolution",
  "extreme_angle",
  "none",
] as const;

export type AiMilestoneMatch =
  | "match"
  | "partial_match"
  | "mismatch"
  | "uncertain";

export type AiImageQuality = "good" | "usable" | "poor";
export type AiImageQualityIssue = (typeof AI_IMAGE_QUALITY_ISSUES)[number];
export type AiAnalysisStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "quota_limited";

export function formatAiMatchLabel(match: AiMilestoneMatch): string {
  switch (match) {
    case "match":
      return "Looks right";
    case "partial_match":
      return "Partly right";
    case "mismatch":
      return "Doesn’t match";
    case "uncertain":
    default:
      return "Not sure";
  }
}

export function formatAiQualityLabel(quality: AiImageQuality): string {
  switch (quality) {
    case "good":
      return "Good";
    case "usable":
      return "Usable";
    case "poor":
    default:
      return "Poor";
  }
}

export function formatAiIssueLabel(issue: AiImageQualityIssue): string {
  switch (issue) {
    case "blur":
      return "Blurry";
    case "low_light":
      return "Too dark";
    case "overexposed":
      return "Overexposed";
    case "glare":
      return "Glare";
    case "obstruction":
      return "Obstructed";
    case "low_resolution":
      return "Low resolution";
    case "extreme_angle":
      return "Difficult angle";
    case "none":
    default:
      return "No issues";
  }
}

export function formatAiErrorMessage(errorCode: string | null): string {
  switch (errorCode) {
    case "PROVIDER_QUOTA_EXHAUSTED":
    case "APP_DAILY_CAP_REACHED":
      return "Smart assistance has reached its current usage limit. Review the photo manually or try again tomorrow.";
    case "PROVIDER_TIMEOUT":
      return "We couldn't generate the summary in time. Your photo is unaffected — review manually or try again shortly.";
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_AUTH_ERROR":
      return "Smart assistance is temporarily unavailable. Review the photo manually or try again shortly.";
    case "EMPTY_AI_OUTPUT":
    case "INVALID_AI_JSON":
    case "INVALID_AI_SCHEMA":
      return "We couldn't generate the summary right now. Review the photo manually or try again.";
    case "LEASE_EXPIRED":
      return "An earlier photo check did not finish in time. You can safely run it again.";
    case "STORAGE_READ_FAILED":
      return "Could not open the submitted photo for inspection right now.";
    default:
      return "Something went wrong while checking this photo. Review manually or please try again.";
  }
}

export interface ApproveModalAiWarning {
  tone: "warning" | "danger";
  title: string;
  message: string;
}

/**
 * Produces a non-blocking warning inside the Manager's Approve confirmation modal
 * when AI Visual Inspection flagged a mismatch, uncertainty, poor quality, or
 * possible prompt injection. Never prevents a human Manager from approving.
 */
export function getApproveModalAiWarning(
  summary: AiEvidenceSummary | undefined
): ApproveModalAiWarning | null {
  const current = summary?.current;
  if (!current || current.status !== "completed" || !current.result) {
    return null;
  }
  const { milestone_match, image_quality, prompt_injection_suspected } =
    current.result;
  if (
    !prompt_injection_suspected &&
    milestone_match === "match" &&
    image_quality !== "poor"
  ) {
    return null;
  }
  const reasons: string[] = [];
  if (milestone_match !== "match") {
    reasons.push(formatAiMatchLabel(milestone_match));
  }
  if (image_quality === "poor") {
    reasons.push("Image: Poor");
  }
  if (prompt_injection_suspected) {
    reasons.push("Suspicious text noticed inside photo");
  }
  const isDanger = milestone_match === "mismatch" || prompt_injection_suspected;
  return {
    tone: isDanger ? "danger" : "warning",
    title: isDanger
      ? "Photo Check Flagged Concerns"
      : "Photo Needs Careful Review",
    message: `Suggested observation noted: ${reasons.join(" · ")}. Confirm you personally reviewed this photo before approving.`,
  };
}

const REJECTION_NOTE_HINT_PATTERN =
  /\b(retake|re-?upload|re-?submit|reject(?:ed)?|wrong photo|mismatch|not visible|blurry|too dark|resend|send\s+(?:me\s+)?again|snd\s+(?:me\s+)?again)\b/i;

/**
 * Non-blocking safeguard against accidental approval when the Manager's note
 * reads like a rejection or retake request.
 */
export function hasRejectionLikeNoteWording(note: string): boolean {
  const trimmed = note.trim();
  if (!trimmed) return false;
  return REJECTION_NOTE_HINT_PATTERN.test(trimmed);
}

export const SUGGESTED_ASSISTANT_QUESTIONS = [
  "What needs my attention today?",
  "Which milestones are overdue?",
  "Which submissions are waiting for review?",
  "Summarise my project progress.",
  "What should I review next?",
  "Which project activities need follow-up?",
] as const;

export const BRIEF_PRIORITY_LEVELS = ["high", "medium", "low"] as const;
export type BriefPriority = (typeof BRIEF_PRIORITY_LEVELS)[number];

/**
 * Plain, customer-friendly error messages adhering to Section 4 wording rules.
 * Never exposes technical AI, model, token, or database implementation jargon.
 */
export function formatCustomerFriendlyAiError(errorCode: string | null): string {
  switch (errorCode) {
    case "PROVIDER_QUOTA_EXHAUSTED":
    case "APP_DAILY_CAP_REACHED":
      return "Smart assistance has reached its current usage limit. You can still review all project numbers below.";
    case "PROVIDER_TIMEOUT":
      return "We couldn't generate the summary in time. Your project information is safe — please try again.";
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_AUTH_ERROR":
    case "AI_DISABLED":
    case "AI_NOT_CONFIGURED":
      return "Smart assistance is temporarily unavailable. You can still review all project information directly below.";
    case "EMPTY_AI_OUTPUT":
    case "INVALID_AI_JSON":
    case "INVALID_AI_SCHEMA":
      return "We couldn't generate the summary right now. Please try again.";
    case "INSUFFICIENT_PROJECT_INFO":
      return "Not enough project information is available yet.";
    case "RATE_LIMITED":
      return "Too many requests right now. Please wait a moment and try again.";
    case "RATE_LIMIT_UNAVAILABLE":
      return "Smart assistance is temporarily unavailable. Please try again in a moment.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export function computeWeeklyPeriodWindow(now = new Date()): {
  periodStartIso: string;
  periodEndIso: string;
  periodKey: string;
  periodLabel: string;
} {
  // Exact 7-day rolling UTC window ending at today's UTC end so weekly metrics stay deterministic per day.
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
  );
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6, 0, 0, 0, 0)
  );

  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const startKey = start.toISOString().slice(0, 10);
  const endKey = end.toISOString().slice(0, 10);
  return {
    periodStartIso: start.toISOString(),
    periodEndIso: end.toISOString(),
    periodKey: `${startKey}_${endKey}`,
    periodLabel: `${fmt.format(start)} – ${fmt.format(end)}`,
  };
}

/**
 * Deterministic fallback narrative for Progress Brief when data is insufficient
 * or when smart commentary is not requested yet. Never invents percentages or dates.
 */
export function buildDeterministicBriefText(
  snapshot: DeterministicProjectSnapshot
): {
  headline: string;
  overallProgress: string;
  milestoneAndBacklog: string;
  weatherSummary: string;
} {
  if (snapshot.projectCount === 0) {
    return {
      headline: "No projects are assigned to you yet.",
      overallProgress:
        "Not enough information is available yet. Create or open a project to track milestones and photo submissions.",
      milestoneAndBacklog:
        "There are no milestones or photo submissions on record yet.",
      weatherSummary: "Not enough information is available yet.",
    };
  }

  if (snapshot.totalMilestones === 0) {
    return {
      headline: `Not enough project information is available yet for ${snapshot.projectName}.`,
      overallProgress:
        "Not enough information is available yet. Add milestones and site details to start tracking progress.",
      milestoneAndBacklog: `${pluralize(snapshot.totalSubmissions, "submission")} recorded, with 0 milestones created so far.`,
      weatherSummary: snapshot.hasWeatherData
        ? `${pluralize(snapshot.weatherEvaluatedRecords, "weather check")} recorded on site.`
        : "Not enough information is available yet.",
    };
  }

  const headline =
    snapshot.overdueMilestones > 0
      ? `${pluralize(snapshot.overdueMilestones, "milestone")} overdue and ${pluralize(snapshot.pendingReviewSubmissions, "submission")} waiting for review.`
      : snapshot.pendingReviewSubmissions > 0
      ? `Your project is moving ahead with ${pluralize(snapshot.pendingReviewSubmissions, "submission")} waiting for review.`
      : `${snapshot.completedMilestones} of ${pluralize(snapshot.totalMilestones, "milestone")} completed with no overdue deadlines.`;

  const overallProgress = `${snapshot.completedMilestones} of ${pluralize(
    snapshot.totalMilestones,
    "milestone"
  )} completed (${snapshot.completionPercent ?? 0}%). ${pluralize(
    snapshot.pendingMilestones,
    "milestone"
  )} still open.`;

  const milestoneAndBacklog = `${pluralize(
    snapshot.pendingReviewSubmissions,
    "submission"
  )} waiting for your review, ${pluralize(
    snapshot.overdueMilestones,
    "overdue milestone"
  )}, and ${pluralize(snapshot.dueSoonMilestones, "milestone")} due soon.`;

  const weatherSummary = snapshot.hasWeatherData
    ? `${pluralize(snapshot.weatherEvaluatedRecords, "weather record")} checked, with ${pluralize(
        snapshot.rainExemptDays,
        "rain-affected day"
      )} recorded.${snapshot.maxRainfallMm !== null ? ` Highest recorded rainfall was ${snapshot.maxRainfallMm} mm.` : ""}`
    : "Not enough information is available yet.";

  return {
    headline,
    overallProgress,
    milestoneAndBacklog,
    weatherSummary,
  };
}

export const WORKER_ASSISTANT_STARTER_QUESTIONS = [
  "What work should I complete next?",
  "Explain my current task.",
  "Which submission needs my attention?",
  "What should I include in my next photo?",
  "What does this milestone require?",
  "What should I correct before resubmitting?",
] as const;

export const NO_CLEAR_MANAGER_REASON_MESSAGE =
  "Please contact your Manager for clarification before submitting again.";

/**
 * Maps internal/provider codes strictly to friendly non-technical Worker copy.
 */
export function formatWorkerAiError(
  errorCode: string | null,
  context: "photo" | "guidance" | "rejection" | "assistant" = "photo"
): string {
  switch (errorCode) {
    case "PROVIDER_QUOTA_EXHAUSTED":
    case "APP_DAILY_CAP_REACHED":
      return context === "photo"
        ? "Smart assistance has reached its current usage limit. You can still submit your photo normally."
        : "Smart assistance has reached its current usage limit. Please review your task details or try again tomorrow.";
    case "RATE_LIMITED":
      return context === "photo"
        ? "You checked photos several times in a row. Wait a moment, or go ahead and submit your photo."
        : "Too many questions right now. Please wait a moment and try again.";
    case "FILE_TOO_LARGE":
      return "This photo is too large to check. Take a fresh photo and try again.";
    case "INVALID_IMAGE":
      return "Only JPEG, PNG, or WebP site photos can be checked.";
    case "AI_DISABLED":
    case "AI_NOT_CONFIGURED":
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_AUTH_ERROR":
    case "PROVIDER_TIMEOUT":
    case "RATE_LIMIT_UNAVAILABLE":
      return context === "photo"
        ? "We couldn't check this photo right now. You can still submit it."
        : "Smart assistance is temporarily unavailable. Please try again shortly.";
    case "EMPTY_AI_OUTPUT":
    case "INVALID_AI_JSON":
    case "INVALID_AI_SCHEMA":
      return context === "photo"
        ? "We couldn't check this photo right now. You can still submit it."
        : "Something went wrong. Please try again.";
    default:
      return context === "photo"
        ? "We couldn't check this photo right now. You can still submit it."
        : "Something went wrong. Please try again.";
  }
}

export function formatWorkerPhotoQualityLabel(
  quality: WorkerPhotoCheckResult["photo_quality"]
): string {
  switch (quality) {
    case "good":
      return "Clear";
    case "usable":
      return "Usable";
    case "poor":
    default:
      return "Needs retake";
  }
}

export function formatWorkerVisibilityLabel(
  visibility: WorkerPhotoCheckResult["work_visibility"]
): string {
  switch (visibility) {
    case "clear":
      return "Work clearly visible";
    case "partly_visible":
      return "Work partly visible";
    case "unclear":
      return "Work unclear";
    case "not_visible":
    default:
      return "Work not visible";
  }
}

export function formatWorkerPhotoIssue(issue: AiImageQualityIssue): string {
  switch (issue) {
    case "blur":
      return "Blurry image";
    case "low_light":
      return "Too dark";
    case "overexposed":
      return "Too bright / washed out";
    case "glare":
      return "Strong glare";
    case "obstruction":
      return "View is blocked";
    case "low_resolution":
      return "Too small / low detail";
    case "extreme_angle":
      return "Hard-to-see angle";
    case "none":
    default:
      return "No issues";
  }
}

export const CLIENT_ASSISTANT_STARTER_QUESTIONS = [
  "What is the current progress of my project?",
  "Which milestones are completed?",
  "What is happening with the current milestone?",
  "What happens next?",
  "Has there been an update to my project?",
  "Are there any confirmed delays?",
] as const;

export function formatClientAiError(errorCode: string | null): string {
  switch (errorCode) {
    case "PROVIDER_QUOTA_EXHAUSTED":
    case "APP_DAILY_CAP_REACHED":
      return "Smart project summaries have reached today's usage limit. Your confirmed project details remain available below.";
    case "PROVIDER_TIMEOUT":
      return "We could not finish creating the summary in time. Your project information is safe — please try again.";
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_AUTH_ERROR":
    case "AI_DISABLED":
    case "AI_NOT_CONFIGURED":
      return "AI summaries are temporarily unavailable. All verified milestones and approved photos remain visible below.";
    case "RATE_LIMITED":
      return "Please wait a moment before requesting another AI summary.";
    case "RATE_LIMIT_UNAVAILABLE":
      return "Smart project summaries are temporarily unavailable. Please try again shortly.";
    default:
      return "We could not prepare the summary right now. Please try again.";
  }
}

export function buildClientDeterministicProgressFallback(
  snapshot: ClientSafeProjectSnapshot
): ClientProgressSummaryAiResult {
  if (snapshot.projectCount === 0 || snapshot.totalMilestones === 0) {
    return {
      headline: `No scheduled stages are recorded yet for ${snapshot.projectName}.`,
      overall_progress_summary:
        "Project milestones have not been published yet. Once your Project Manager schedules work stages and approves finished photos, confirmed progress will appear here.",
      completed_milestones_summary: "0 milestones have been completed and approved so far.",
      current_and_upcoming_summary:
        "No upcoming milestone schedule is available yet.",
      delays_and_changes_summary: snapshot.delayVisibilityEnabled
        ? "No confirmed delays are currently recorded."
        : "No client-visible delays are reported.",
      what_to_expect_next: [
        "Check back after your Project Manager publishes project milestones.",
      ],
      data_confidence_note:
        "Limited project schedule details are available right now.",
      insufficient_data: true,
    };
  }

  const pct = snapshot.progressPercent ?? 0;
  return {
    headline: `${snapshot.completedMilestones} of ${formatClientPlural(
      snapshot.totalMilestones,
      "milestone"
    )} completed (${pct}%) on ${snapshot.projectName}.`,
    overall_progress_summary: `${snapshot.completedMilestones} of ${snapshot.totalMilestones} milestones are officially approved (${pct}%), with ${formatClientPlural(
      snapshot.approvedPhotosCount,
      "approved photo"
    )} published for your review.`,
    completed_milestones_summary:
      snapshot.completedMilestoneTitles.length > 0
        ? `Completed milestones: ${snapshot.completedMilestoneTitles.join(", ")}.`
        : "No milestones have been marked completed yet.",
    current_and_upcoming_summary: snapshot.currentOrNextMilestone
      ? `Current active stage: ${snapshot.currentOrNextMilestone.title} at ${snapshot.currentOrNextMilestone.siteName} (target date ${snapshot.currentOrNextMilestone.dueDate}).`
      : "All scheduled milestones are currently completed.",
    delays_and_changes_summary:
      snapshot.delayVisibilityEnabled && snapshot.confirmedDelayCount > 0
        ? `${formatClientPlural(
            snapshot.confirmedDelayCount,
            "confirmed delay update"
          )} recorded on your project schedule.`
        : "No confirmed delays are recorded in your visible project updates.",
    what_to_expect_next: snapshot.currentOrNextMilestone
      ? [
          `Next expected update is completion and review of ${snapshot.currentOrNextMilestone.title}.`,
          "Approved site photos will appear in your Approved Photos gallery once verified.",
        ]
      : ["Review your completed milestones and approved photos in the gallery."],
    data_confidence_note:
      "Based strictly on confirmed project milestones and manager-approved photos.",
    insufficient_data: false,
  };
}
