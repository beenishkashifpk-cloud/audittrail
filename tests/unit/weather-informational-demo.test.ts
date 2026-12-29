import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import { POST as postWeatherCheckRoute } from "@/app/api/manager/penalties/weather-check/route";
import { calculateMilestonePenalty } from "@/lib/domain/penalties";
import { createSafeDefaultPolicy } from "@/lib/domain/state-machine";
import {
  classifyWeatherThreshold,
  parseOpenMeteoDailyResponse,
} from "@/lib/domain/weather";
import { fetchSiteWeatherForDate } from "@/lib/server/weather";

const PROJECT_ID = "55181ae9-bc66-49fa-bb18-15edd448ef8d";
const MILESTONE_ID = "f9a236bf-8d28-4cb9-8170-1e204ec5c81e";
const SITE_ID = "d3b322be-c532-4057-8184-b3b11b6e7710";

describe("Informational weather assessment separation & Open-Meteo boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 29,
      limit: 30,
      windowSeconds: 600,
    });
  });

  it("evaluates rain threshold in informational mode without calculating penalties or charges", () => {
    const policy = {
      ...createSafeDefaultPolicy(PROJECT_ID),
      penalty_enforcement_enabled: false,
      rain_weather_variable: "precipitation_sum" as const,
      rain_threshold_mm: 10,
      grace_period_hours: 12,
    };

    const weatherByDate = new Map([
      [
        "2026-12-05",
        {
          localDate: "2026-12-05",
          rainfallMm: 18.8,
          weatherVariable: "precipitation_sum" as const,
          dataSource: "era5_archive" as const,
          fetchStatus: "success" as const,
          precipitationHours: 9,
          retrievedAt: "2026-12-29T17:00:00Z",
        },
      ],
      [
        "2026-12-06",
        {
          localDate: "2026-12-06",
          rainfallMm: 0,
          weatherVariable: "precipitation_sum" as const,
          dataSource: "era5_archive" as const,
          fetchStatus: "success" as const,
          precipitationHours: 0,
          retrievedAt: "2026-12-29T17:00:00Z",
        },
      ],
      [
        "2026-12-07",
        {
          localDate: "2026-12-07",
          rainfallMm: 4.3,
          weatherVariable: "precipitation_sum" as const,
          dataSource: "era5_archive" as const,
          fetchStatus: "success" as const,
          precipitationHours: 11,
          retrievedAt: "2026-12-29T17:00:00Z",
        },
      ],
    ]);

    const res = calculateMilestonePenalty({
      milestoneDueAt: "2026-12-04T12:00:00Z",
      milestoneStatus: "pending",
      milestoneReviewedAt: null,
      siteTimezone: "Asia/Karachi",
      policy,
      submissions: [],
      weatherByDate,
      nowIso: "2026-12-07T18:00:00Z",
    });

    expect(res.enforcementEnabled).toBe(false);
    expect(res.status).toBe("disabled_unconfirmed");
    expect(res.computedAmount).toBeNull();
    expect(res.chargeableDays).toBe(0);
    expect(res.rainExemptDays).toBe(1);
    const dec05 = res.breakdown.find((d) => d.localDate === "2026-12-05");
    expect(dec05?.dayStatus).toBe("rain_exempt");
    expect(dec05?.rainfallMm).toBe(18.8);
    expect(dec05?.precipitationHours).toBe(9);
    expect(dec05?.dataKind).toBe("historical_reanalysis");
    const dec06 = res.breakdown.find((d) => d.localDate === "2026-12-06");
    expect(dec06?.rainfallMm).toBe(0);
    expect(dec06?.reason).toContain("Below threshold");
    const dec07 = res.breakdown.find((d) => d.localDate === "2026-12-07");
    expect(dec07?.rainfallMm).toBe(4.3);
    expect(dec07?.reason).toContain("Below threshold");
  });

  it("classifies above-threshold, below-threshold, zero-rain, unconfigured, and unavailable accurately", () => {
    expect(
      classifyWeatherThreshold({
        rainfallMm: 18.8,
        thresholdMm: 10,
        fetchStatus: "success",
      })
    ).toBe("threshold_exceeded");
    expect(
      classifyWeatherThreshold({
        rainfallMm: 10,
        thresholdMm: 10,
        fetchStatus: "success",
      })
    ).toBe("threshold_exceeded");
    expect(
      classifyWeatherThreshold({
        rainfallMm: 0,
        thresholdMm: 10,
        fetchStatus: "success",
      })
    ).toBe("below_threshold");
    expect(
      classifyWeatherThreshold({
        rainfallMm: 4.3,
        thresholdMm: 10,
        fetchStatus: "success",
      })
    ).toBe("below_threshold");
    expect(
      classifyWeatherThreshold({
        rainfallMm: 5.0,
        thresholdMm: null,
        fetchStatus: "success",
      })
    ).toBe("unconfigured");
    expect(
      classifyWeatherThreshold({
        rainfallMm: null,
        thresholdMm: 10,
        fetchStatus: "failed",
      })
    ).toBe("unavailable");
    expect(
      classifyWeatherThreshold({
        rainfallMm: null,
        thresholdMm: 10,
        fetchStatus: "pending_archive",
      })
    ).toBe("unavailable");
  });

  it("parses precipitation_hours while keeping null/missing values unavailable", () => {
    const parsed = parseOpenMeteoDailyResponse({
      payload: {
        daily: {
          time: ["2026-12-05", "2026-12-06"],
          precipitation_sum: [18.8, null],
          precipitation_hours: [9, null],
        },
      },
      requestedDates: ["2026-12-05", "2026-12-06"],
      variable: "precipitation_sum",
      source: "era5_archive",
      timeZone: "Asia/Karachi",
      referenceNowMs: Date.parse("2026-12-29T17:00:00Z"),
    });

    expect(parsed[0]).toEqual({
      localDate: "2026-12-05",
      rainfallMm: 18.8,
      precipitationHours: 9,
      dataSource: "era5_archive",
      fetchStatus: "success",
    });
    expect(parsed[1].rainfallMm).toBeNull();
    expect(parsed[1].fetchStatus).toBe("failed");
  });

  it("handles upcoming Forecast API responses cleanly without persisting as historical archive", async () => {
    const upsertSpy = vi.fn();
    mockCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn(async () => ({
        data: [
          {
            site_id: SITE_ID,
            project_id: PROJECT_ID,
            site_name: "QA Test Site A",
            latitude: 33.6844,
            longitude: 73.0479,
            timezone: "Asia/Karachi",
          },
        ],
        error: null,
      })),
      from: vi.fn(() => ({ upsert: upsertSpy })),
    });

    const futureDate = "2099-01-05";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          latitude: 33.63796,
          longitude: 73.0273,
          elevation: 527,
          daily: {
            time: [futureDate],
            precipitation_sum: [0],
            precipitation_hours: [0],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await fetchSiteWeatherForDate({
      siteId: SITE_ID,
      localDate: futureDate,
      weatherVariable: "precipitation_sum",
    });

    expect(res.endpointKind).toBe("upcoming_forecast");
    expect(res.dataSource).toBe("upcoming_forecast");
    expect(res.rainfallMm).toBe(0);
    expect(res.precipitationHours).toBe(0);
    expect(res.persistedToHistory).toBe(false);
    expect(res.fetchStatus).toBe("success");
    expect(upsertSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  it("reports failed Forecast API calls as unavailable (never zero rainfall)", async () => {
    mockCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn(async () => ({
        data: [
          {
            site_id: SITE_ID,
            project_id: PROJECT_ID,
            site_name: "QA Test Site A",
            latitude: 33.6844,
            longitude: 73.0479,
            timezone: "Asia/Karachi",
          },
        ],
        error: null,
      })),
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }));

    const res = await fetchSiteWeatherForDate({
      siteId: SITE_ID,
      localDate: "2099-01-06",
      weatherVariable: "precipitation_sum",
    });

    expect(res.fetchStatus).toBe("failed");
    expect(res.dataSource).toBe("unavailable");
    expect(res.rainfallMm).toBeNull();
    expect(res.errorMessage).toContain("503");

    fetchSpy.mockRestore();
  });

  it("blocks unauthenticated and unauthorized callers on POST /api/manager/penalties/weather-check", async () => {
    mockGetAuthenticatedContext.mockResolvedValueOnce(null);
    const unauth = await postWeatherCheckRoute(
      new Request("https://audittrail.test/api/manager/penalties/weather-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          milestoneId: MILESTONE_ID,
          assessmentDate: "2026-12-05",
        }),
      })
    );
    expect(unauth.status).toBe(401);

    mockGetAuthenticatedContext.mockResolvedValueOnce({
      userId: "worker-1",
      email: "w@audittrail.test",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValueOnce(null);
    const forbidden = await postWeatherCheckRoute(
      new Request("https://audittrail.test/api/manager/penalties/weather-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: PROJECT_ID,
          milestoneId: MILESTONE_ID,
          assessmentDate: "2026-12-05",
        }),
      })
    );
    expect(forbidden.status).toBe(403);
  });
});
