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
      return "New evidence submitted";
    case "submission_approved":
    case "milestone_approved":
    case "evidence_approved":
      return "Evidence approved";
    case "submission_rejected":
    case "milestone_rejected":
    case "evidence_rejected":
      return "Evidence rejected";
    case "penalty_applied":
      return "Late-fee update";
    case "weather_exemption_granted":
      return "Weather delay accepted";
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

export function formatNotificationActivityMessage(params: {
  eventType: string;
  milestoneTitle?: string | null;
  fallbackSubject?: string | null;
}): string {
  const label = formatNotificationEventLabel(params.eventType);
  const cleanMilestone = params.milestoneTitle?.trim();
  if (cleanMilestone) {
    return `${label}: ${cleanMilestone}`;
  }

  const rawSubject = params.fallbackSubject?.trim() ?? "";
  if (rawSubject) {
    const withoutDemoPrefix = rawSubject.replace(/^\[Demo\s*->[^\]]*\]\s*/i, "");
    const withoutProjectSuffix = withoutDemoPrefix.replace(/\s*\([^()]*\)\s*$/, "");
    const colonIdx = withoutProjectSuffix.indexOf(":");
    if (colonIdx !== -1 && colonIdx < withoutProjectSuffix.length - 1) {
      const subjectDetail = withoutProjectSuffix.slice(colonIdx + 1).trim();
      if (subjectDetail) {
        return `${label}: ${subjectDetail}`;
      }
    }
    return withoutProjectSuffix || label;
  }

  return label;
}

const SYNTHETIC_DEMO_NAME_RE = /^(?:worker|manager|client|admin)\.demo$/i;

export function formatRecipientDisplayLabel(params: {
  recipientName?: string | null;
  recipientEmail?: string | null;
  eventType?: string | null;
}): string {
  const name = params.recipientName?.trim() ?? "";
  const email = params.recipientEmail?.trim().toLowerCase() ?? "";

  if (name && !SYNTHETIC_DEMO_NAME_RE.test(name) && !name.includes("@")) {
    return name;
  }

  const token = `${name} ${email}`.toLowerCase();
  if (token.includes("manager")) return "Project Manager";
  if (token.includes("worker")) return "Field Worker";
  if (token.includes("client")) return "Client";
  if (token.includes("admin")) return "Administrator";

  if (params.eventType === "evidence_submitted") return "Project Manager";
  if (
    params.eventType === "evidence_approved" ||
    params.eventType === "evidence_rejected" ||
    params.eventType === "penalty_applied" ||
    params.eventType === "weather_exemption_granted"
  ) {
    return "Field Worker";
  }

  return "Team member";
}

export function sanitizeCustomerNotificationText(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    /RESEND_API_KEY|EMAIL_DEMO_OVERRIDE_TO|resend\s+api\s+key|not\s+configured/i.test(
      trimmed
    )
  ) {
    return "Email updates are not set up yet. Your team can still see updates in AuditTrail.";
  }
  return trimmed;
}

export interface ManagerDecisionDisplay {
  kind:
    | "weather_accepted"
    | "weather_not_accepted"
    | "amount_adjusted"
    | "info_only"
    | "delay_checked";
  label: string;
  tone: "verified" | "neutral" | "info";
  isInformational: boolean;
  explanation: string | null;
  weatherDate: string | null;
  rainfallText: string | null;
  thresholdText: string | null;
}

export function classifyManagerDecisionDisplay(params: {
  eventType?: string;
  reason?: string | null;
  previousAmount?: number | null;
  newAmount?: number | null;
  enforcementEnabled?: boolean;
}): ManagerDecisionDisplay {
  const rawReason = params.reason?.trim() ?? "";
  const isAcceptedPrefix = /^Weather delay accepted\s*\(no deduction\)\s*:/i.test(
    rawReason
  );
  const isNotAcceptedPrefix =
    /^Weather delay not accepted\s*\(informational review\)\s*:/i.test(rawReason);

  const dateMatch = rawReason.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const rainfallMatch = rawReason.match(/(\d+(?:\.\d+)?)\s*mm\b/i);
  const thresholdMatch = rawReason.match(
    /(?:>=|>|<=|<|threshold(?:\s+of)?)\s*(\d+(?:\.\d+)?)\s*mm(?:\/day)?/i
  );

  if (isAcceptedPrefix) {
    return {
      kind: "weather_accepted",
      label: "Weather Delay Accepted — No Deduction",
      tone: "verified",
      isInformational: true,
      explanation:
        rawReason.replace(/^Weather delay accepted\s*\(no deduction\)\s*:\s*/i, "") ||
        null,
      weatherDate: dateMatch?.[1] ?? null,
      rainfallText: rainfallMatch ? `${rainfallMatch[1]} mm` : null,
      thresholdText: thresholdMatch ? `${thresholdMatch[1]} mm/day` : null,
    };
  }

  if (isNotAcceptedPrefix) {
    return {
      kind: "weather_not_accepted",
      label: "Weather Delay Not Accepted — No Deduction",
      tone: "neutral",
      isInformational: true,
      explanation:
        rawReason.replace(
          /^Weather delay not accepted\s*\(informational review\)\s*:\s*/i,
          ""
        ) || null,
      weatherDate: dateMatch?.[1] ?? null,
      rainfallText: rainfallMatch ? `${rainfallMatch[1]} mm` : null,
      thresholdText: thresholdMatch ? `${thresholdMatch[1]} mm/day` : null,
    };
  }

  if (params.eventType === "overridden") {
    if (params.enforcementEnabled === false && (params.newAmount ?? null) === 0) {
      return {
        kind: "weather_accepted",
        label: "Informational Decision — No Deduction",
        tone: "verified",
        isInformational: true,
        explanation: rawReason || null,
        weatherDate: dateMatch?.[1] ?? null,
        rainfallText: rainfallMatch ? `${rainfallMatch[1]} mm` : null,
        thresholdText: thresholdMatch ? `${thresholdMatch[1]} mm/day` : null,
      };
    }
    return {
      kind: "amount_adjusted",
      label: "Amount Adjusted",
      tone: "verified",
      isInformational: false,
      explanation: rawReason || null,
      weatherDate: dateMatch?.[1] ?? null,
      rainfallText: rainfallMatch ? `${rainfallMatch[1]} mm` : null,
      thresholdText: thresholdMatch ? `${thresholdMatch[1]} mm/day` : null,
    };
  }

  if (params.eventType === "disabled_unconfirmed") {
    return {
      kind: "info_only",
      label: "Recorded (Late Fees Off)",
      tone: "neutral",
      isInformational: true,
      explanation: rawReason || null,
      weatherDate: null,
      rainfallText: null,
      thresholdText: null,
    };
  }

  return {
    kind: "delay_checked",
    label: "Weather & Delay Check",
    tone: "info",
    isInformational: params.enforcementEnabled === false,
    explanation: rawReason || null,
    weatherDate: null,
    rainfallText: null,
    thresholdText: null,
  };
}

function humanizeToken(raw: string): string {
  const cleaned = raw.replaceAll("_", " ").replaceAll("-", " ").trim();
  if (!cleaned) return "Unknown";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
