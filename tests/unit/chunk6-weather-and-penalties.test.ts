import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockCreateAdminSupabaseClient = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

import { createSafeDefaultPolicy } from "@/lib/domain/state-machine";
import {
  APPROVED_CHUNK6_BASELINE_RULES,
  calculateMilestonePenalty,
  type WeatherDayInput,
} from "@/lib/domain/penalties";
import {
  getLocalDateAndTimeParts,
  getLocalDayUtcBounds,
  parseOpenMeteoDailyResponse,
} from "@/lib/domain/weather";
import { ensureSiteWeatherForDates } from "@/lib/server/weather";
import type { ProjectPolicy } from "@/lib/domain/types";

function makeConfirmedPolicy(
  overrides: Partial<ProjectPolicy> = {}
): ProjectPolicy {
  return {
    ...createSafeDefaultPolicy("11111111-1111-4111-8111-111111111111"),
    penalty_enforcement_enabled: true,
    penalty_currency: "PKR",
    penalty_rate_per_day: 5000,
    penalty_max_cap: 20000,
    rain_weather_variable: APPROVED_CHUNK6_BASELINE_RULES.rain_weather_variable,
    rain_threshold_mm: APPROVED_CHUNK6_BASELINE_RULES.rain_threshold_mm,
    weather_archive_lag_policy:
      APPROVED_CHUNK6_BASELINE_RULES.weather_archive_lag_policy,
    deadline_day_mode: APPROVED_CHUNK6_BASELINE_RULES.deadline_day_mode,
    resubmission_clock_policy:
      APPROVED_CHUNK6_BASELINE_RULES.resubmission_clock_policy,
    grace_period_hours: APPROVED_CHUNK6_BASELINE_RULES.grace_period_hours,
    ...overrides,
  };
}

describe("Chunk 6: Timezone & Open-Meteo Weather Parsing Invariants", () => {
  it("converts UTC timestamps accurately to site IANA local dates & day boundaries", () => {
    // 2026-11-02T20:30:00Z is already 2026-11-03 01:30 in Asia/Karachi (UTC+5)
    const utcMs = Date.parse("2026-11-02T20:30:00Z");
    const karachiParts = getLocalDateAndTimeParts(utcMs, "Asia/Karachi");
    expect(karachiParts.localDate).toBe("2026-11-03");
    expect(karachiParts.hour).toBe(1);

    const bounds = getLocalDayUtcBounds("2026-11-03", "Asia/Karachi");
    expect(bounds.startUtcMs).toBe(Date.parse("2026-11-02T19:00:00Z"));
    expect(bounds.endUtcMs).toBe(Date.parse("2026-11-03T19:00:00Z"));
  });

  it("NEVER converts null or missing Open-Meteo precipitation into 0 mm", () => {
    const parsed = parseOpenMeteoDailyResponse({
      payload: {
        daily: {
          time: ["2026-11-01", "2026-11-02", "2026-11-18"],
          precipitation_sum: [0, null, null],
        },
      },
      requestedDates: [
        "2026-11-01",
        "2026-11-02",
        "2026-11-10", // completely omitted by API
        "2026-11-18", // inside ~5-day lag relative to ref date 2026-11-20
      ],
      variable: "precipitation_sum",
      source: "era5_archive",
      timeZone: "Asia/Karachi",
      referenceNowMs: Date.parse("2026-11-20T12:00:00Z"),
    });

    // Confirmed 0.0 mm is valid dry weather
    expect(parsed[0]).toEqual({
      localDate: "2026-11-01",
      rainfallMm: 0,
      dataSource: "era5_archive",
      fetchStatus: "success",
    });

    // Null value outside lag stays null + failed (NEVER 0!)
    expect(parsed[1].rainfallMm).toBeNull();
    expect(parsed[1].fetchStatus).toBe("failed");

    // Omitted old date stays null + failed
    expect(parsed[2].rainfallMm).toBeNull();
    expect(parsed[2].fetchStatus).toBe("failed");

    // Null inside ~5-day ERA5 lag becomes pending_archive with rainfallMm = null
    expect(parsed[3].rainfallMm).toBeNull();
    expect(parsed[3].fetchStatus).toBe("pending_archive");
  });
});

describe("Chunk 6: Penalty Engine, Rain Exemptions & Resubmission Clock", () => {
  it("keeps penalty_enforcement_enabled=false disabled_unconfirmed with null amount", () => {
    const res = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-01T12:00:00Z",
      milestoneStatus: "pending",
      milestoneReviewedAt: null,
      siteTimezone: "Asia/Karachi",
      policy: createSafeDefaultPolicy("proj-1"),
      submissions: [],
      weatherByDate: new Map(),
      nowIso: "2026-11-10T12:00:00Z",
    });

    expect(res.enforcementEnabled).toBe(false);
    expect(res.status).toBe("disabled_unconfirmed");
    expect(res.computedAmount).toBeNull();
  });

  it("respects 12h grace window with 0 penalty when submitted within grace", () => {
    const policy = makeConfirmedPolicy();
    const res = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-02T13:00:00Z", // 18:00 PKT
      milestoneStatus: "approved",
      milestoneReviewedAt: "2026-11-03T10:00:00Z",
      siteTimezone: "Asia/Karachi",
      policy,
      submissions: [
        {
          submissionId: "sub-1",
          receivedAt: "2026-11-02T22:00:00Z", // 03:00 PKT Nov 03 (inside 12h grace ending 06:00 PKT!)
          reviewStatus: "approved",
          reviewedAt: "2026-11-03T10:00:00Z",
        },
      ],
      weatherByDate: new Map(),
      nowIso: "2026-11-20T12:00:00Z",
    });

    expect(res.totalLateDays).toBe(0);
    expect(res.chargeableDays).toBe(0);
    expect(res.computedAmount).toBe(0);
  });

  it("excludes Manager review wait intervals, exempts heavy rain >= 10mm, and applies max cap", () => {
    const policy = makeConfirmedPolicy({
      penalty_rate_per_day: 5000,
      penalty_max_cap: 8000,
    });

    // Due Nov 02 06:00 PKT + 12h grace = Nov 02 18:00 PKT (01:00Z + 12h = 13:00Z -> Nov 02 PKT)
    // Attempt 1 submitted Nov 02 22:00 PKT -> Manager waits 2 full days before rejecting Nov 04 22:00 PKT
    // Worker works Nov 05 (heavy rain 14.5mm), Nov 06 (dry 0mm), Nov 07 (dry 2mm) and submits Nov 07 15:00 PKT
    const weatherByDate = new Map<string, WeatherDayInput>([
      [
        "2026-11-02",
        {
          localDate: "2026-11-02",
          rainfallMm: 0,
          weatherVariable: "precipitation_sum",
          dataSource: "era5_archive",
          fetchStatus: "success",
        },
      ],
      [
        "2026-11-05",
        {
          localDate: "2026-11-05",
          rainfallMm: 14.5, // >= 10mm -> rain_exempt!
          weatherVariable: "precipitation_sum",
          dataSource: "era5_archive",
          fetchStatus: "success",
        },
      ],
      [
        "2026-11-06",
        {
          localDate: "2026-11-06",
          rainfallMm: 0.0,
          weatherVariable: "precipitation_sum",
          dataSource: "era5_archive",
          fetchStatus: "success",
        },
      ],
      [
        "2026-11-07",
        {
          localDate: "2026-11-07",
          rainfallMm: 2.0,
          weatherVariable: "precipitation_sum",
          dataSource: "era5_archive",
          fetchStatus: "success",
        },
      ],
    ]);

    const res = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-02T01:00:00Z", // 06:00 PKT
      milestoneStatus: "approved",
      milestoneReviewedAt: "2026-11-08T10:00:00Z",
      siteTimezone: "Asia/Karachi",
      policy,
      submissions: [
        {
          submissionId: "sub-1",
          receivedAt: "2026-11-02T17:00:00Z", // 22:00 PKT Nov 02
          reviewStatus: "rejected",
          reviewedAt: "2026-11-04T19:00:00Z", // 00:00 PKT Nov 05 (entire Nov 03 & Nov 04 were Manager wait!)
        },
        {
          submissionId: "sub-2",
          receivedAt: "2026-11-07T10:00:00Z", // 15:00 PKT Nov 07
          reviewStatus: "approved",
          reviewedAt: "2026-11-08T10:00:00Z",
        },
      ],
      weatherByDate,
      nowIso: "2026-11-20T12:00:00Z",
    });

    const dayNov03 = res.breakdown.find((b) => b.localDate === "2026-11-03");
    const dayNov04 = res.breakdown.find((b) => b.localDate === "2026-11-04");
    const dayNov05 = res.breakdown.find((b) => b.localDate === "2026-11-05");

    expect(dayNov03?.dayStatus).toBe("review_wait_excluded");
    expect(dayNov04?.dayStatus).toBe("review_wait_excluded");
    expect(dayNov05?.dayStatus).toBe("rain_exempt");

    // Chargeable: Nov 02 (before 22:00 PKT submission), Nov 06, Nov 07 = 3 chargeable days
    // Uncapped = 3 * 5000 = 15000; Cap = 8000 -> computedAmount MUST be capped at 8000!
    expect(res.rainExemptDays).toBe(1);
    expect(res.chargeableDays).toBe(3);
    expect(res.computedAmount).toBe(8000);
    expect(res.status).toBe("computed");
  });

  it("avoids double-counting an end-of-day 23:59 cutoff tail when work finishes next day", () => {
    const policy = makeConfirmedPolicy({
      grace_period_hours: 0,
      penalty_rate_per_day: 2500,
      penalty_max_cap: null,
    });
    const weatherByDate = new Map<string, WeatherDayInput>([
      [
        "2026-11-03",
        {
          localDate: "2026-11-03",
          rainfallMm: 0.5,
          weatherVariable: "precipitation_sum",
          dataSource: "era5_archive",
          fetchStatus: "success",
        },
      ],
    ]);

    const res = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-02T23:59:00Z",
      milestoneStatus: "approved",
      milestoneReviewedAt: "2026-11-03T12:00:00Z",
      siteTimezone: "UTC",
      policy,
      submissions: [
        {
          submissionId: "sub-eod",
          receivedAt: "2026-11-03T10:00:00Z",
          reviewStatus: "approved",
          reviewedAt: "2026-11-03T12:00:00Z",
        },
      ],
      weatherByDate,
      nowIso: "2026-11-20T12:00:00Z",
    });

    expect(res.candidateDates).toEqual(["2026-11-03"]);
    expect(res.chargeableDays).toBe(1);
    expect(res.computedAmount).toBe(2500);
  });

  it("holds missing/lag weather days as manual_review_required and honors provisional_forecast only when enabled", () => {
    const baseWeather = new Map<string, WeatherDayInput>([
      [
        "2026-11-04",
        {
          localDate: "2026-11-04",
          rainfallMm: 16.0,
          weatherVariable: "precipitation_sum",
          dataSource: "forecast_past_days",
          fetchStatus: "success",
        },
      ],
    ]);

    const manualPolicy = makeConfirmedPolicy({
      weather_archive_lag_policy: "manual_review",
    });
    const manualRes = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-03T06:00:00Z",
      milestoneStatus: "pending",
      milestoneReviewedAt: null,
      siteTimezone: "UTC",
      policy: manualPolicy,
      submissions: [],
      weatherByDate: baseWeather,
      nowIso: "2026-11-05T12:00:00Z",
    });

    expect(manualRes.status).toBe("manual_review_required");
    expect(manualRes.manualReviewDays).toBeGreaterThan(0);
    expect(manualRes.rainExemptDays).toBe(0);

    const provisionalPolicy = makeConfirmedPolicy({
      weather_archive_lag_policy: "provisional_forecast",
    });
    const provRes = calculateMilestonePenalty({
      milestoneDueAt: "2026-11-03T06:00:00Z",
      milestoneStatus: "pending",
      milestoneReviewedAt: null,
      siteTimezone: "UTC",
      policy: provisionalPolicy,
      submissions: [],
      weatherByDate: baseWeather,
      nowIso: "2026-11-05T12:00:00Z",
    });

    expect(provRes.rainExemptDays).toBe(1);
  });
});

describe("Chunk 6: Open-Meteo Server Adapter Caching & Outage Resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  });

  it("reuses settled ERA5 DB cache without external calls and records unavailable/failed safely on HTTP errors", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Upstream error", { status: 503 }));

    const upsertSpy = vi.fn(async () => ({ error: null }));

    mockCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn(async () => ({
        data: [
          {
            site_id: "site-1",
            project_id: "proj-1",
            site_name: "Roof Alpha",
            latitude: 33.6844,
            longitude: 73.0479,
            timezone: "Asia/Karachi",
          },
        ],
        error: null,
      })),
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              in: vi.fn(async () => ({
                data: [
                  {
                    site_id: "site-1",
                    local_date: "2026-10-01",
                    timezone: "Asia/Karachi",
                    data_source: "era5_archive",
                    weather_variable: "precipitation_sum",
                    rainfall_mm: 12.4,
                    fetch_status: "success",
                    fetched_at: "2026-10-15T00:00:00Z",
                  },
                ],
                error: null,
              })),
            })),
          })),
        })),
        upsert: upsertSpy,
      })),
    });

    const res = await ensureSiteWeatherForDates({
      siteId: "site-1",
      dates: ["2026-10-01", "2026-10-02"],
      weatherVariable: "precipitation_sum",
      allowProvisionalForecast: false,
    });

    // Cached 2026-10-01 hit + only 2026-10-02 queried once -> failed cleanly without false 0 mm!
    expect(res.get("2026-10-01")?.rainfallMm).toBe(12.4);
    expect(res.get("2026-10-01")?.fetchStatus).toBe("success");
    expect(res.get("2026-10-02")?.rainfallMm).toBeNull();
    expect(res.get("2026-10-02")?.dataSource).toBe("unavailable");
    expect(res.get("2026-10-02")?.fetchStatus).toBe("failed");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toContain("start_date=2026-10-02");
    expect(upsertSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockRestore();
  });
});
