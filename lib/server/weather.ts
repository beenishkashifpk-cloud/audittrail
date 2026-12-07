import "server-only";

import {
  isDateInEra5ArchiveLagWindow,
  parseOpenMeteoDailyResponse,
  type ParsedOpenMeteoDay,
} from "@/lib/domain/weather";
import type { WeatherDataSource, WeatherFetchStatus } from "@/lib/domain/types";
import { getServerEnv } from "@/lib/env";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface EnsuredWeatherRecord {
  siteId: string;
  localDate: string;
  timezone: string;
  weatherVariable: "precipitation_sum" | "rain_sum";
  dataSource: WeatherDataSource;
  fetchStatus: WeatherFetchStatus;
  rainfallMm: number | null;
  fetchedAt: string;
}

interface SiteTargetRow {
  site_id: string;
  project_id: string;
  site_name: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

function getArchiveUrlHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return "open-meteo";
  }
}

/**
 * Queries DB cache (`weather_records`) first for a site's local calendar dates,
 * fetches missing/unfinalized dates from Open-Meteo Historical Archive (with optional
 * Forecast `past_days` fallback ONLY when policy enables `provisional_forecast`),
 * and persists exact provenance + nulls (never `null -> 0`).
 */
export async function ensureSiteWeatherForDates(params: {
  siteId: string;
  dates: string[];
  weatherVariable: "precipitation_sum" | "rain_sum";
  allowProvisionalForecast: boolean;
}): Promise<Map<string, EnsuredWeatherRecord>> {
  const { siteId, dates, weatherVariable, allowProvisionalForecast } = params;
  const uniqueDates = Array.from(new Set(dates)).sort();
  const result = new Map<string, EnsuredWeatherRecord>();

  if (uniqueDates.length === 0) {
    return result;
  }

  const admin = createAdminSupabaseClient();

  const { data: targetRows, error: targetErr } = await admin.rpc(
    "get_site_weather_target",
    { p_site_id: siteId }
  );

  const siteTarget = (Array.isArray(targetRows) ? targetRows[0] : targetRows) as
    | SiteTargetRow
    | null
    | undefined;

  if (
    targetErr ||
    !siteTarget ||
    !Number.isFinite(Number(siteTarget.latitude)) ||
    !Number.isFinite(Number(siteTarget.longitude))
  ) {
    for (const d of uniqueDates) {
      result.set(d, {
        siteId,
        localDate: d,
        timezone: "UTC",
        weatherVariable,
        dataSource: "unavailable",
        fetchStatus: "failed",
        rainfallMm: null,
        fetchedAt: new Date().toISOString(),
      });
    }
    return result;
  }

  const latitude = Number(siteTarget.latitude);
  const longitude = Number(siteTarget.longitude);
  const siteTimezone = siteTarget.timezone || "UTC";

  // 1. Check PostgreSQL cache first
  const { data: cachedRows } = await admin
    .from("weather_records")
    .select(
      "site_id, local_date, timezone, data_source, weather_variable, rainfall_mm, fetch_status, fetched_at"
    )
    .eq("site_id", siteId)
    .eq("provider", "open-meteo")
    .in("local_date", uniqueDates);

  const cachedByDate = new Map(
    (cachedRows ?? []).map((row) => [row.local_date as string, row])
  );

  const datesToFetch: string[] = [];
  for (const d of uniqueDates) {
    const cached = cachedByDate.get(d);
    if (!cached) {
      datesToFetch.push(d);
      continue;
    }

    const cachedVar = cached.weather_variable as string | null;
    const cachedSource = cached.data_source as WeatherDataSource;
    const cachedStatus = cached.fetch_status as WeatherFetchStatus;
    const inLagNow = isDateInEra5ArchiveLagWindow(d, siteTimezone);

    // Finalized ERA5 archive row matching the requested variable is immutable cache hit!
    if (
      cachedStatus === "success" &&
      cachedSource === "era5_archive" &&
      cachedVar === weatherVariable &&
      cached.rainfall_mm !== null
    ) {
      result.set(d, {
        siteId,
        localDate: d,
        timezone: cached.timezone as string,
        weatherVariable,
        dataSource: cachedSource,
        fetchStatus: cachedStatus,
        rainfallMm: Number(cached.rainfall_mm),
        fetchedAt: cached.fetched_at as string,
      });
      continue;
    }

    // Provisional forecast still inside active lag window can be reused if provisional is allowed
    // and recently fetched (< 6 hours old), otherwise upgrade to ERA5 once lag window clears.
    const fetchedAgeMs = Date.now() - new Date(cached.fetched_at as string).getTime();
    if (
      allowProvisionalForecast &&
      inLagNow &&
      cachedStatus === "success" &&
      cachedSource === "forecast_past_days" &&
      cachedVar === weatherVariable &&
      cached.rainfall_mm !== null &&
      fetchedAgeMs < 6 * 3_600_000
    ) {
      result.set(d, {
        siteId,
        localDate: d,
        timezone: cached.timezone as string,
        weatherVariable,
        dataSource: cachedSource,
        fetchStatus: cachedStatus,
        rainfallMm: Number(cached.rainfall_mm),
        fetchedAt: cached.fetched_at as string,
      });
      continue;
    }

    datesToFetch.push(d);
  }

  if (datesToFetch.length === 0) {
    return result;
  }

  // Clamp archive request strictly up to site today's date (never query future dates)
  const startDate = datesToFetch[0];
  const endDate = datesToFetch[datesToFetch.length - 1];
  const env = getServerEnv();
  const retrievedAt = new Date().toISOString();

  let parsedArchiveDays: ParsedOpenMeteoDay[] = [];
  let archiveErrorMessage: string | null = null;
  let archiveMeta: Record<string, unknown> = {};

  try {
    const archiveUrl = new URL(env.OPEN_METEO_ARCHIVE_URL);
    archiveUrl.searchParams.set("latitude", latitude.toFixed(5));
    archiveUrl.searchParams.set("longitude", longitude.toFixed(5));
    archiveUrl.searchParams.set("start_date", startDate);
    archiveUrl.searchParams.set("end_date", endDate);
    archiveUrl.searchParams.set("daily", weatherVariable);
    archiveUrl.searchParams.set("timezone", siteTimezone);

    const res = await fetch(archiveUrl.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
    });

    if (!res.ok) {
      archiveErrorMessage = `Open-Meteo Archive HTTP ${res.status}`;
    } else {
      const json = (await res.json()) as Record<string, unknown>;
      archiveMeta = {
        apiHost: getArchiveUrlHost(env.OPEN_METEO_ARCHIVE_URL),
        gridLatitude: json.latitude ?? null,
        gridLongitude: json.longitude ?? null,
        elevation: json.elevation ?? null,
        utcOffsetSeconds: json.utc_offset_seconds ?? null,
        returnedTimezone: json.timezone ?? siteTimezone,
        retrievedAt,
      };
      parsedArchiveDays = parseOpenMeteoDailyResponse({
        payload: json,
        requestedDates: datesToFetch,
        variable: weatherVariable,
        source: "era5_archive",
        timeZone: siteTimezone,
      });
    }
  } catch (err) {
    archiveErrorMessage =
      err instanceof Error ? err.message : "Open-Meteo Archive request failed";
  }

  if (archiveErrorMessage) {
    parsedArchiveDays = datesToFetch.map((d) => ({
      localDate: d,
      rainfallMm: null,
      dataSource: "unavailable" as const,
      fetchStatus: isDateInEra5ArchiveLagWindow(d, siteTimezone)
        ? ("pending_archive" as const)
        : ("failed" as const),
    }));
  }

  // Optional Provisional Forecast fallback ONLY for pending_archive lag-window dates
  // when the project policy explicitly enabled `provisional_forecast`.
  const lagDatesNeedingProvisional = allowProvisionalForecast
    ? parsedArchiveDays
        .filter((d) => d.fetchStatus === "pending_archive")
        .map((d) => d.localDate)
    : [];

  let provisionalByDate = new Map<string, ParsedOpenMeteoDay>();
  let forecastMeta: Record<string, unknown> | null = null;
  let forecastErrorMessage: string | null = null;

  if (lagDatesNeedingProvisional.length > 0) {
    try {
      const forecastUrl = new URL(env.OPEN_METEO_FORECAST_URL);
      forecastUrl.searchParams.set("latitude", latitude.toFixed(5));
      forecastUrl.searchParams.set("longitude", longitude.toFixed(5));
      forecastUrl.searchParams.set("past_days", "14");
      forecastUrl.searchParams.set("forecast_days", "1");
      forecastUrl.searchParams.set("daily", weatherVariable);
      forecastUrl.searchParams.set("timezone", siteTimezone);

      const fRes = await fetch(forecastUrl.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(7000),
        cache: "no-store",
      });

      if (!fRes.ok) {
        forecastErrorMessage = `Open-Meteo Forecast HTTP ${fRes.status}`;
      } else {
        const fJson = (await fRes.json()) as Record<string, unknown>;
        forecastMeta = {
          apiHost: getArchiveUrlHost(env.OPEN_METEO_FORECAST_URL),
          gridLatitude: fJson.latitude ?? null,
          gridLongitude: fJson.longitude ?? null,
          elevation: fJson.elevation ?? null,
          provisional: true,
          retrievedAt,
        };
        const parsedForecast = parseOpenMeteoDailyResponse({
          payload: fJson,
          requestedDates: lagDatesNeedingProvisional,
          variable: weatherVariable,
          source: "forecast_past_days",
          timeZone: siteTimezone,
        });
        provisionalByDate = new Map(
          parsedForecast.map((item) => [item.localDate, item])
        );
      }
    } catch (err) {
      forecastErrorMessage =
        err instanceof Error ? err.message : "Open-Meteo Forecast request failed";
    }
  }

  const upsertRows: Array<Record<string, unknown>> = [];
  for (const day of parsedArchiveDays) {
    const provisional = provisionalByDate.get(day.localDate);
    const chosen =
      day.fetchStatus === "success"
        ? day
        : provisional && provisional.fetchStatus === "success"
        ? provisional
        : day;

    const record: EnsuredWeatherRecord = {
      siteId,
      localDate: chosen.localDate,
      timezone: siteTimezone,
      weatherVariable,
      dataSource: chosen.dataSource,
      fetchStatus: chosen.fetchStatus,
      rainfallMm: chosen.rainfallMm,
      fetchedAt: retrievedAt,
    };
    result.set(chosen.localDate, record);

    upsertRows.push({
      site_id: siteId,
      local_date: chosen.localDate,
      timezone: siteTimezone,
      provider: "open-meteo",
      data_source: chosen.dataSource,
      weather_variable: weatherVariable,
      rainfall_mm: chosen.rainfallMm,
      fetch_status: chosen.fetchStatus,
      raw_metadata: {
        ...(chosen.dataSource === "forecast_past_days"
          ? forecastMeta ?? {}
          : archiveMeta),
        ...(archiveErrorMessage ? { archiveError: archiveErrorMessage } : {}),
        ...(forecastErrorMessage ? { forecastError: forecastErrorMessage } : {}),
        retrievedAt,
      },
      fetched_at: retrievedAt,
    });
  }

  if (upsertRows.length > 0) {
    await admin
      .from("weather_records")
      .upsert(upsertRows, { onConflict: "site_id,local_date,provider" });
  }

  return result;
}
