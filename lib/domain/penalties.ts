import { getMissingPenaltyRuleFields } from "./state-machine";
import type {
  PenaltyAssessmentStatus,
  PenaltyDayBreakdown,
  ProjectPolicy,
  WeatherDataSource,
  WeatherFetchStatus,
} from "./types";
import {
  addLocalDays,
  enumerateLocalDates,
  getLocalDateAndTimeParts,
  getLocalDayUtcBounds,
} from "./weather";

/**
 * Approved baseline technical defaults for UI presets (Stage 1 team approval):
 * - precipitation_sum >= 10.0 mm/day
 * - ERA5 lag policy = 'manual_review'
 * - Daily linear penalty + cap on calendar_days
 * - final_approved_submission clock excluding Manager review wait intervals + 12h grace
 *
 * Financial rates (penalty_currency, penalty_rate_per_day, penalty_max_cap) and
 * penalty_enforcement_enabled remain unset / FALSE until explicitly configured per project.
 */
export const APPROVED_CHUNK6_BASELINE_RULES = {
  rain_weather_variable: "precipitation_sum" as const,
  rain_threshold_mm: 10,
  weather_archive_lag_policy: "manual_review" as const,
  deadline_day_mode: "calendar_days" as const,
  resubmission_clock_policy: "final_approved_submission" as const,
  grace_period_hours: 12,
} as const;

export interface SubmissionAttemptWindow {
  submissionId: string;
  receivedAt: string;
  reviewStatus: "pending_review" | "approved" | "rejected" | "superseded";
  reviewedAt: string | null;
}

export interface WeatherDayInput {
  localDate: string;
  rainfallMm: number | null;
  weatherVariable: "precipitation_sum" | "rain_sum" | null;
  dataSource: WeatherDataSource | null;
  fetchStatus: WeatherFetchStatus | null;
  precipitationHours?: number | null;
  retrievedAt?: string | null;
}

export interface PenaltyCalculationInput {
  milestoneDueAt: string;
  milestoneStatus: "pending" | "submitted" | "approved" | "rejected";
  milestoneReviewedAt: string | null;
  siteTimezone: string;
  policy: ProjectPolicy;
  submissions: SubmissionAttemptWindow[];
  weatherByDate: Map<string, WeatherDayInput>;
  nowIso?: string;
}

export interface PenaltyCalculationOutput {
  enforcementEnabled: boolean;
  status: PenaltyAssessmentStatus;
  totalLateDays: number;
  rainExemptDays: number;
  manualReviewDays: number;
  chargeableDays: number;
  ratePerDaySnapshot: number | null;
  currencySnapshot: string | null;
  computedAmount: number | null;
  candidateDates: string[];
  breakdown: PenaltyDayBreakdown[];
  missingPolicyFields: string[];
  explanation: string;
}

function overlapMs(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): number {
  const start = Math.max(aStart, bStart);
  const end = Math.min(aEnd, bEnd);
  return Math.max(0, end - start);
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  const valid = intervals
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  if (valid.length === 0) return [];
  const merged: Array<[number, number]> = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const last = merged[merged.length - 1];
    const [curStart, curEnd] = valid[i];
    if (curStart <= last[1]) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }
  return merged;
}

/**
 * Determines which site-local calendar dates must be fetched from Open-Meteo
 * and evaluated for weather exemptions, strictly before calling external APIs.
 */
export function computeCandidateLateDates(params: {
  milestoneDueAt: string;
  milestoneStatus: "pending" | "submitted" | "approved" | "rejected";
  milestoneReviewedAt: string | null;
  siteTimezone: string;
  gracePeriodHours: number | null;
  resubmissionClockPolicy: "first_submission" | "final_approved_submission" | null;
  submissions: SubmissionAttemptWindow[];
  nowIso?: string;
}): {
  effectiveDeadlineMs: number;
  clockEndMs: number;
  candidateDates: string[];
  reviewWaitIntervals: Array<[number, number]>;
} {
  const {
    milestoneDueAt,
    milestoneStatus,
    milestoneReviewedAt,
    siteTimezone,
    gracePeriodHours,
    resubmissionClockPolicy,
    submissions,
    nowIso = new Date().toISOString(),
  } = params;

  const dueMs = new Date(milestoneDueAt).getTime();
  const graceMs = Math.max(0, Number(gracePeriodHours ?? 0)) * 3_600_000;
  const effectiveDeadlineMs = dueMs + graceMs;
  const nowMs = new Date(nowIso).getTime();

  const sortedSubs = [...submissions].sort(
    (a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime()
  );

  // Build Manager review wait intervals ([submitted_at, reviewed_at ?? now]) so
  // workers are NEVER charged penalty days while waiting for a Manager review!
  const rawWaitIntervals: Array<[number, number]> = [];
  for (let i = 0; i < sortedSubs.length; i++) {
    const s = sortedSubs[i];
    const subMs = new Date(s.receivedAt).getTime();
    let endWaitMs = nowMs;
    if (s.reviewedAt) {
      endWaitMs = new Date(s.reviewedAt).getTime();
    } else if (s.reviewStatus === "approved" || s.reviewStatus === "rejected") {
      endWaitMs = milestoneReviewedAt
        ? new Date(milestoneReviewedAt).getTime()
        : subMs;
    } else if (s.reviewStatus === "superseded" && sortedSubs[i + 1]) {
      endWaitMs = new Date(sortedSubs[i + 1].receivedAt).getTime();
    }
    rawWaitIntervals.push([subMs, Math.max(subMs, endWaitMs)]);
  }
  const reviewWaitIntervals = mergeIntervals(rawWaitIntervals);

  let clockEndMs = nowMs;
  if (sortedSubs.length > 0) {
    if (resubmissionClockPolicy === "first_submission") {
      clockEndMs = new Date(sortedSubs[0].receivedAt).getTime();
    } else {
      const approvedSub = sortedSubs.find((s) => s.reviewStatus === "approved");
      const pendingSub = sortedSubs.find((s) => s.reviewStatus === "pending_review");
      if (milestoneStatus === "approved" && approvedSub) {
        clockEndMs = new Date(approvedSub.receivedAt).getTime();
      } else if (milestoneStatus === "submitted" && pendingSub) {
        clockEndMs = new Date(pendingSub.receivedAt).getTime();
      } else {
        // Still 'pending' or 'rejected' awaiting valid evidence: accrue up to now
        clockEndMs = nowMs;
      }
    }
  }

  if (!Number.isFinite(effectiveDeadlineMs) || clockEndMs <= effectiveDeadlineMs) {
    return {
      effectiveDeadlineMs,
      clockEndMs,
      candidateDates: [],
      reviewWaitIntervals,
    };
  }

  const cutoffParts = getLocalDateAndTimeParts(effectiveDeadlineMs, siteTimezone);
  const endParts = getLocalDateAndTimeParts(clockEndMs, siteTimezone);

  // Avoid counting a late-evening cutoff sliver (<2h left in day, e.g. 23:59 deadline)
  // as an extra full calendar day when completion slips into subsequent days.
  const firstCheckDate =
    cutoffParts.hour >= 22 && endParts.localDate > cutoffParts.localDate
      ? addLocalDays(cutoffParts.localDate, 1)
      : cutoffParts.localDate;

  const candidateDates = enumerateLocalDates(firstCheckDate, endParts.localDate);
  return {
    effectiveDeadlineMs,
    clockEndMs,
    candidateDates,
    reviewWaitIntervals,
  };
}

/**
 * Deterministic, pure server-side penalty calculator using pre-cached weather records.
 * Respects `penalty_enforcement_enabled = FALSE`, excludes Manager review wait time,
 * grants weather exemptions only on confirmed heavy rainfall, and NEVER assumes "no rain"
 * when weather records are missing, null, failed, or inside the ~5-day ERA5 archive lag.
 */
export function calculateMilestonePenalty(
  input: PenaltyCalculationInput
): PenaltyCalculationOutput {
  const {
    milestoneDueAt,
    milestoneStatus,
    milestoneReviewedAt,
    siteTimezone,
    policy,
    submissions,
    weatherByDate,
    nowIso,
  } = input;

  const missingPolicyFields = getMissingPenaltyRuleFields(policy);
  const windowInfo = computeCandidateLateDates({
    milestoneDueAt,
    milestoneStatus,
    milestoneReviewedAt,
    siteTimezone,
    gracePeriodHours: policy.grace_period_hours,
    resubmissionClockPolicy: policy.resubmission_clock_policy,
    submissions,
    nowIso,
  });

  const enforcementActive =
    Boolean(policy.penalty_enforcement_enabled) && missingPolicyFields.length === 0;
  const hasWeatherRules =
    Boolean(policy.rain_weather_variable) &&
    policy.rain_threshold_mm !== null &&
    policy.rain_threshold_mm !== undefined;

  if (!enforcementActive) {
    // Informational mode: NEVER compute financial deductions or mark days chargeable.
    // Still evaluate configured rain thresholds against retrieved weather data when available.
    const infoBreakdown: PenaltyDayBreakdown[] = [];
    let infoRainExempt = 0;
    let infoManualReview = 0;
    const thresholdMm = hasWeatherRules ? Number(policy.rain_threshold_mm) : null;
    const variable = policy.rain_weather_variable ?? null;
    const allowProvisional =
      policy.weather_archive_lag_policy === "provisional_forecast";

    if (hasWeatherRules && thresholdMm !== null && variable) {
      for (const localDate of windowInfo.candidateDates) {
        const weather = weatherByDate.get(localDate);
        if (
          !weather ||
          weather.fetchStatus !== "success" ||
          weather.rainfallMm === null
        ) {
          infoManualReview += 1;
          infoBreakdown.push({
            localDate,
            dayStatus: "manual_review",
            rainfallMm: weather?.rainfallMm ?? null,
            thresholdMm,
            weatherVariable: weather?.weatherVariable ?? variable,
            dataSource: weather?.dataSource ?? "unavailable",
            fetchStatus: weather?.fetchStatus ?? "failed",
            precipitationHours: weather?.precipitationHours ?? null,
            dataKind: "unavailable",
            retrievedAt: weather?.retrievedAt ?? null,
            reason:
              weather?.fetchStatus === "pending_archive"
                ? "Inside ~6-day ERA5 archive delay; awaiting finalized historical reanalysis or Manager review."
                : "Weather data unavailable; held for Manager review (never assumed dry).",
          });
          continue;
        }

        const isProvisional = weather.dataSource === "forecast_past_days";
        const exceeded = weather.rainfallMm >= thresholdMm;
        if (exceeded) {
          if (!isProvisional || allowProvisional) {
            infoRainExempt += 1;
          } else {
            infoManualReview += 1;
          }
          infoBreakdown.push({
            localDate,
            dayStatus: !isProvisional || allowProvisional ? "rain_exempt" : "manual_review",
            rainfallMm: weather.rainfallMm,
            thresholdMm,
            weatherVariable: weather.weatherVariable ?? variable,
            dataSource: weather.dataSource,
            fetchStatus: weather.fetchStatus,
            precipitationHours: weather.precipitationHours ?? null,
            dataKind: isProvisional ? "recent_forecast" : "historical_reanalysis",
            retrievedAt: weather.retrievedAt ?? null,
            reason: isProvisional
              ? `Weather threshold exceeded (${weather.rainfallMm} mm >= ${thresholdMm} mm via recent forecast model — awaiting ERA5 archive or Manager review).`
              : `Weather threshold exceeded (${weather.rainfallMm} mm >= ${thresholdMm} mm via historical ERA5 reanalysis — possible rain-exempt day for Manager review).`,
          });
        } else {
          infoBreakdown.push({
            localDate,
            dayStatus: isProvisional && !allowProvisional ? "manual_review" : "review_wait_excluded",
            rainfallMm: weather.rainfallMm,
            thresholdMm,
            weatherVariable: weather.weatherVariable ?? variable,
            dataSource: weather.dataSource,
            fetchStatus: weather.fetchStatus,
            precipitationHours: weather.precipitationHours ?? null,
            dataKind: isProvisional ? "recent_forecast" : "historical_reanalysis",
            retrievedAt: weather.retrievedAt ?? null,
            reason: isProvisional
              ? `Below threshold (${weather.rainfallMm} mm < ${thresholdMm} mm via recent forecast model — informational only, no deduction).`
              : `Below threshold (${weather.rainfallMm} mm < ${thresholdMm} mm via historical ERA5 reanalysis — informational only, no deduction).`,
          });
        }
      }
    }

    return {
      enforcementEnabled: false,
      status: "disabled_unconfirmed",
      totalLateDays: windowInfo.candidateDates.length,
      rainExemptDays: infoRainExempt,
      manualReviewDays: infoManualReview,
      chargeableDays: 0,
      ratePerDaySnapshot: policy.penalty_rate_per_day,
      currencySnapshot: policy.penalty_currency,
      computedAmount: null,
      candidateDates: windowInfo.candidateDates,
      breakdown: infoBreakdown,
      missingPolicyFields,
      explanation: !policy.penalty_enforcement_enabled
        ? hasWeatherRules
          ? infoRainExempt > 0
            ? `Informational mode (late-fee rules off, no deduction). ${infoRainExempt} day(s) exceeded the ${thresholdMm} mm threshold — awaiting Manager review.`
            : infoManualReview > 0
            ? `Informational mode (late-fee rules off, no deduction). ${infoManualReview} day(s) need weather archive confirmation or Manager review.`
            : "Informational mode (late-fee rules off, no deduction). Weather rules are active for review."
          : "Penalty enforcement is disabled and rain threshold rules are not yet configured for this project policy."
        : `Missing confirmed penalty rules: ${missingPolicyFields.join(", ")}.`,
    };
  }

  const ratePerDay = Number(policy.penalty_rate_per_day ?? 0);
  const currency = policy.penalty_currency ?? "PKR";
  const maxCap =
    policy.penalty_max_cap !== null && policy.penalty_max_cap !== undefined
      ? Number(policy.penalty_max_cap)
      : null;
  const thresholdMm = Number(policy.rain_threshold_mm ?? 10);
  const variable = policy.rain_weather_variable ?? "precipitation_sum";
  const allowProvisional =
    policy.weather_archive_lag_policy === "provisional_forecast";

  if (windowInfo.candidateDates.length === 0) {
    return {
      enforcementEnabled: true,
      status: "computed",
      totalLateDays: 0,
      rainExemptDays: 0,
      manualReviewDays: 0,
      chargeableDays: 0,
      ratePerDaySnapshot: ratePerDay,
      currencySnapshot: currency,
      computedAmount: 0,
      candidateDates: [],
      breakdown: [],
      missingPolicyFields: [],
      explanation: "No chargeable overdue days past the configured deadline and grace window.",
    };
  }

  const breakdown: PenaltyDayBreakdown[] = [];
  let totalLateDays = 0;
  let rainExemptDays = 0;
  let manualReviewDays = 0;
  let chargeableDays = 0;

  for (const localDate of windowInfo.candidateDates) {
    const { startUtcMs, endUtcMs } = getLocalDayUtcBounds(localDate, siteTimezone);
    const activeWindowOverlap = overlapMs(
      startUtcMs,
      endUtcMs,
      windowInfo.effectiveDeadlineMs,
      windowInfo.clockEndMs
    );

    let reviewWaitOverlap = 0;
    for (const [wStart, wEnd] of windowInfo.reviewWaitIntervals) {
      reviewWaitOverlap += overlapMs(
        Math.max(startUtcMs, windowInfo.effectiveDeadlineMs),
        Math.min(endUtcMs, windowInfo.clockEndMs),
        wStart,
        wEnd
      );
    }

    const netWorkerOverdueMs = Math.max(0, activeWindowOverlap - reviewWaitOverlap);
    if (netWorkerOverdueMs === 0) {
      breakdown.push({
        localDate,
        dayStatus: "review_wait_excluded",
        rainfallMm: null,
        thresholdMm,
        weatherVariable: variable,
        dataSource: null,
        fetchStatus: null,
        reason:
          "Excluded from chargeable delay: awaiting Manager review during this day.",
      });
      continue;
    }

    totalLateDays += 1;
    const weather = weatherByDate.get(localDate);

    // Fail-safe check: NEVER assume missing, null, failed, or non-approved provisional data means "no rain"!
    if (
      !weather ||
      weather.fetchStatus !== "success" ||
      weather.rainfallMm === null ||
      (weather.dataSource === "forecast_past_days" && !allowProvisional)
    ) {
      manualReviewDays += 1;
      const reason =
        weather?.fetchStatus === "pending_archive"
          ? "Inside ~5-day Open-Meteo ERA5 archive delay; held for Manual Review rather than assuming zero rainfall."
          : weather?.dataSource === "forecast_past_days"
          ? "Provisional forecast data requires finalized ERA5 archive confirmation under current policy."
          : "Weather data unavailable or failed; held for Manual Review (never assumed dry).";

      breakdown.push({
        localDate,
        dayStatus: "manual_review",
        rainfallMm: weather?.rainfallMm ?? null,
        thresholdMm,
        weatherVariable: weather?.weatherVariable ?? variable,
        dataSource: weather?.dataSource ?? "unavailable",
        fetchStatus: weather?.fetchStatus ?? "failed",
        reason,
      });
      continue;
    }

    if (weather.rainfallMm >= thresholdMm) {
      rainExemptDays += 1;
      breakdown.push({
        localDate,
        dayStatus: "rain_exempt",
        rainfallMm: weather.rainfallMm,
        thresholdMm,
        weatherVariable: weather.weatherVariable ?? variable,
        dataSource: weather.dataSource,
        fetchStatus: weather.fetchStatus,
        reason: `Heavy rainfall exemption granted (${weather.rainfallMm} mm >= ${thresholdMm} mm threshold via ${weather.dataSource}).`,
      });
    } else {
      chargeableDays += 1;
      breakdown.push({
        localDate,
        dayStatus: "chargeable",
        rainfallMm: weather.rainfallMm,
        thresholdMm,
        weatherVariable: weather.weatherVariable ?? variable,
        dataSource: weather.dataSource,
        fetchStatus: weather.fetchStatus,
        reason: `Chargeable late day (${weather.rainfallMm} mm < ${thresholdMm} mm rain threshold via ${weather.dataSource}).`,
      });
    }
  }

  const rawAmount = chargeableDays * ratePerDay;
  const cappedAmount =
    maxCap !== null ? Math.min(rawAmount, maxCap) : rawAmount;
  const computedAmount = Math.round(cappedAmount * 100) / 100;
  const status: PenaltyAssessmentStatus =
    manualReviewDays > 0 ? "manual_review_required" : "computed";

  return {
    enforcementEnabled: true,
    status,
    totalLateDays,
    rainExemptDays,
    manualReviewDays,
    chargeableDays,
    ratePerDaySnapshot: ratePerDay,
    currencySnapshot: currency,
    computedAmount,
    candidateDates: windowInfo.candidateDates,
    breakdown,
    missingPolicyFields: [],
    explanation:
      manualReviewDays > 0
        ? `${chargeableDays} chargeable day(s), ${rainExemptDays} rain-exempt day(s), and ${manualReviewDays} day(s) awaiting confirmed weather archive / manual review.`
        : `${chargeableDays} chargeable late day(s) out of ${totalLateDays} (${rainExemptDays} exempted for rainfall >= ${thresholdMm} mm).`,
  };
}
