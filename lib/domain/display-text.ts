import type { DuplicateStatus, LocationStatus } from "@/lib/domain/types";

const INTERNAL_NOTE_PREFIX_RE =
  /^(?:\[(?:internal|qa|test|debug)[^\]]*\]\s*|(?:internal|qa|test|debug)(?:_[a-z0-9]+)*\s*:\s*)+/i;

const INTERNAL_MARKER_ONLY_RE =
  /^(?:\[(?:internal|qa|test|debug)[^\]]*\]|(?:internal|qa|test|debug)(?:_[a-z0-9]+)*\s*:?)$/i;

const QA_EDIT_PREFIX_RE =
  /^updated\s+via\s+edit\s+milestone\s+ui\s*:\s*/i;

const INTERNAL_BOILERPLATE_DESCRIPTION_RE =
  /\bisolated\s+(?:staging\s+|reversible\s+)?(?:closure\s+)?qa\b|\bsynthetic\s+demonstration\s+project\b|\bfor\s+(?:full\s+lifecycle|rejection\s+and\s+resubmission|isolated\s+closure)\s+qa\b|\bstaging\s+e2e\b/i;

const DEMO_PREFIX_RE = /^\[(?:demo|staging|qa)\s*(?:->|:)?[^\]]*\]\s*/i;

function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Strips internal-looking prefixes/markers from retake or rejection notes on display
 * while preserving meaningful human feedback from the manager. Never alters DB values.
 */
export function sanitizeWorkerRetakeNote(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const stripped = trimmed.replace(INTERNAL_NOTE_PREFIX_RE, "").trim();
  if (!stripped || INTERNAL_MARKER_ONLY_RE.test(stripped)) {
    return null;
  }

  return stripped;
}

/**
 * Cleans internal QA/test boilerplate from project or task descriptions on display.
 * Returns null when the entire description is purely internal QA text so the UI can
 * omit it instead of inventing fake text. Real work instructions are preserved.
 */
export function sanitizeUserFacingDescription(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  let text = raw.trim();
  if (!text) return null;

  text = text.replace(QA_EDIT_PREFIX_RE, "").trim();
  text = text.replace(INTERNAL_NOTE_PREFIX_RE, "").trim();
  if (!text) return null;

  if (INTERNAL_BOILERPLATE_DESCRIPTION_RE.test(text)) {
    return null;
  }

  return capitalizeFirst(text);
}

/**
 * Formats a distance cleanly in plain units (no cluttered decimals at large distances).
 */
export function formatPlainDistance(distanceMeters: number): string {
  const safe = Math.max(0, distanceMeters);
  if (safe >= 10_000) {
    return `${Math.round(safe / 1000)} km`;
  }
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)} km`;
  }
  return `${Math.round(safe)} m`;
}

/**
 * Formats distance relative to an allowed site radius in plain English.
 * Example: "272 km away (limit 150 m)" or "45 m from site (limit 150 m)".
 */
export function formatHumanDistanceAway(
  distanceMeters: number | null | undefined,
  radiusMeters?: number | null
): string {
  if (distanceMeters === null || distanceMeters === undefined) {
    return "Location not captured";
  }

  const distText = formatPlainDistance(distanceMeters);
  if (radiusMeters === null || radiusMeters === undefined) {
    return distText;
  }

  const limitText = `${Math.round(radiusMeters)} m`;
  if (distanceMeters > radiusMeters) {
    return `${distText} away (limit ${limitText})`;
  }
  return `${distText} from site (limit ${limitText})`;
}

/**
 * Produces a concise plain-English location line for Worker screens.
 */
export function formatWorkerDistanceSummary(
  distanceMeters: number | null | undefined,
  radiusMeters?: number | null,
  locationStatus?: LocationStatus | null
): string {
  if (locationStatus === "unavailable" || distanceMeters === null || distanceMeters === undefined) {
    return "Location not captured";
  }
  if (locationStatus === "poor_accuracy") {
    return "Weak location signal";
  }
  if (locationStatus === "borderline") {
    return "Near site edge";
  }

  const distText = formatPlainDistance(distanceMeters);
  if (
    locationStatus === "outside" ||
    (radiusMeters !== null &&
      radiusMeters !== undefined &&
      distanceMeters > radiusMeters)
  ) {
    return `Too far from site (${distText})`;
  }

  return `At site (${distText})`;
}

/**
 * Produces one simple plain-English check summary line for Worker History cards.
 */
export function formatWorkerHistoryCheckLine(params: {
  locationStatus: LocationStatus;
  distanceMeters: number | null;
  radiusMeters?: number | null;
  duplicateStatus?: DuplicateStatus | null;
}): string {
  const parts: string[] = [];

  switch (params.locationStatus) {
    case "inside":
      parts.push(
        params.distanceMeters !== null
          ? `At site (${formatPlainDistance(params.distanceMeters)})`
          : "At site"
      );
      break;
    case "borderline":
      parts.push("Near site edge");
      break;
    case "poor_accuracy":
      parts.push("Weak location signal");
      break;
    case "outside":
      parts.push(
        params.distanceMeters !== null
          ? `Too far from site (${formatPlainDistance(params.distanceMeters)})`
          : "Away from site"
      );
      break;
    case "unavailable":
      parts.push("Location not captured");
      break;
    case "manual_review":
    default:
      parts.push("Location needs checking");
      break;
  }

  if (params.duplicateStatus === "exact_match") {
    parts.push("Same photo used before");
  } else if (params.duplicateStatus === "similar_match") {
    parts.push("Looks like an earlier photo");
  }

  return parts.join(" · ");
}

/**
 * Formats stored notification subjects cleanly on display without altering the DB.
 */
export function formatCustomerNotificationSubject(
  rawSubject: string,
  eventType?: string | null
): string {
  let text = rawSubject.trim();
  if (!text) {
    if (eventType === "evidence_submitted") return "New photo";
    if (eventType === "evidence_approved") return "Approved";
    if (eventType === "evidence_rejected") return "Please redo";
    return "Project update";
  }

  text = text.replace(DEMO_PREFIX_RE, "").trim();
  text = text.replace(INTERNAL_NOTE_PREFIX_RE, "").trim();

  // Map legacy notification titles stored in DB into approved simple English.
  text = text
    .replace(/^New\s+Evidence\s+Submitted\s*:\s*/i, "New photo: ")
    .replace(/^Resubmission\s+Required\s*:\s*/i, "Please redo: ")
    .replace(/^(?:Evidence|Milestone)\s+Approved\s*:\s*/i, "Approved: ")
    .replace(/^(?:Evidence|Milestone)\s+Rejected\s*:\s*/i, "Please redo: ");

  return text || "Project update";
}

/**
 * Strips internal markers and demo routing tags from notification popover summaries.
 */
export function formatCustomerNotificationBody(
  rawSummary: string | null | undefined
): string | null {
  if (!rawSummary) return null;
  let text = rawSummary.trim();
  if (!text) return null;

  text = text.replace(DEMO_PREFIX_RE, "").trim();
  // Strip embedded internal marker prefixes like "Manager says: INTERNAL_REJECT_SECRET_NOTE: ..."
  text = text.replace(
    /\b(?:internal|qa|test|debug)(?:_[a-z0-9]+)*\s*:\s*/gi,
    ""
  );
  text = text.replace(/\[(?:internal|qa|test|debug)[^\]]*\]\s*/gi, "").trim();

  return text || null;
}

/**
 * Formats common IANA timezone strings into friendly names for non-technical users.
 */
export function formatFriendlyTimezone(timeZone: string): string {
  if (timeZone === "Asia/Karachi") return "Pakistan time";
  return timeZone;
}
