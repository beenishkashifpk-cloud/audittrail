import type { MilestoneStatus } from "@/lib/domain/types";

export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function isMilestoneStatus(status: string): status is MilestoneStatus {
  return (
    status === "pending" ||
    status === "submitted" ||
    status === "approved" ||
    status === "rejected"
  );
}

export function formatMilestoneStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Waiting for Photo";
    case "submitted":
      return "Waiting for Review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    default:
      return humanizeToken(status);
  }
}

export function formatProjectRoleLabel(role: string): string {
  switch (role) {
    case "manager":
      return "Manager";
    case "worker":
      return "Worker";
    case "client":
      return "Client";
    case "admin":
      return "Admin";
    default:
      return humanizeToken(role);
  }
}

export function formatProjectStatusLabel(status: string): string {
  switch (status) {
    case "active":
      return "Active";
    case "completed":
      return "Completed";
    case "archived":
      return "Archived";
    default:
      return humanizeToken(status);
  }
}

export function formatImageFormatLabel(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
    case "image/jpg":
      return "JPEG";
    case "image/png":
      return "PNG";
    case "image/webp":
      return "WebP";
    case "image/heic":
      return "HEIC";
    default:
      return "Image";
  }
}

export function formatDelayDayStatusLabel(status: string): string {
  switch (status) {
    case "rain_exempt":
      return "Rain Exempt";
    case "chargeable":
      return "Counted as Late";
    case "manual_review":
      return "Needs Weather Check";
    case "grace_period":
      return "Grace Period";
    case "non_working":
    case "weekend":
      return "Non-Working Day";
    default:
      return humanizeToken(status);
  }
}

export function formatWeatherSourceLabel(
  dataSource: string | null | undefined
): string {
  switch (dataSource) {
    case "era5_archive":
      return "Historical reanalysis (ERA5)";
    case "forecast_past_days":
    case "forecast":
      return "Forecast model (recent days)";
    case "upcoming_forecast":
      return "Forecast model (upcoming)";
    case "unavailable":
      return "Weather data unavailable";
    case null:
    case undefined:
    case "":
    case "n/a":
      return "Not available yet";
    default:
      return humanizeToken(dataSource);
  }
}

export function formatWeatherVariableLabel(
  variable: string | null | undefined
): string {
  switch (variable) {
    case "precipitation_sum":
      return "Total precipitation";
    case "rain_sum":
      return "Rain only";
    case null:
    case undefined:
    case "":
      return "Rainfall";
    default:
      return humanizeToken(variable);
  }
}

export function formatAssessmentStatusLabel(
  status: string | null | undefined
): string {
  switch (status) {
    case "computed":
      return "Calculated";
    case "manual_review_required":
      return "Needs Weather Check";
    case "overridden":
      return "Adjusted";
    case "disabled_unconfirmed":
      return "Turned Off";
    case null:
    case undefined:
    case "":
      return "Not Checked";
    default:
      return humanizeToken(status);
  }
}

export function formatNotificationEventLabel(eventType: string): string {
  switch (eventType) {
    case "submission_received":
    case "evidence_submitted":
      return "Photo submitted";
    case "submission_approved":
    case "milestone_approved":
      return "Evidence approved";
    case "submission_rejected":
    case "milestone_rejected":
      return "Resubmission requested";
    case "penalty_assessed":
    case "delay_assessed":
      return "Delay check updated";
    case "penalty_overridden":
      return "Delay amount adjusted";
    case "duplicate_flagged":
      return "Photo match flagged";
    default:
      return humanizeToken(eventType);
  }
}

function humanizeToken(raw: string): string {
  const cleaned = raw.replaceAll("_", " ").replaceAll("-", " ").trim();
  if (!cleaned) return "Unknown";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
