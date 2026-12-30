import type { WeatherDataSource, WeatherFetchStatus } from "./types";

export const RECOMMENDED_RAIN_VARIABLE = "precipitation_sum" as const;
export const RECOMMENDED_RAIN_THRESHOLD_MM = 10;
/**
 * Open-Meteo ERA5 Historical Archive updates daily with an ~5 day processing lag.
 * Dates within the last 6 local days are treated as inside the archive lag window.
 */
export const ERA5_ARCHIVE_LAG_DAYS = 6;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertValidYmd(ymd: string): [number, number, number] {
  if (!DATE_RE.test(ymd)) {
    throw new Error(`Invalid YYYY-MM-DD local date: "${ymd}"`);
  }
  const [y, m, d] = ymd.split("-").map(Number);
  return [y, m, d];
}

export function addLocalDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = assertValidYmd(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function enumerateLocalDates(startYmd: string, endYmd: string): string[] {
  assertValidYmd(startYmd);
  assertValidYmd(endYmd);
  if (endYmd < startYmd) return [];
  const dates: string[] = [];
  let cursor = startYmd;
  // Guard max 3660 days (10 years) to prevent accidental unbounded loops
  for (let i = 0; i < 3660; i++) {
    dates.push(cursor);
    if (cursor === endYmd) break;
    cursor = addLocalDays(cursor, 1);
  }
  return dates;
}

export function getLocalDateAndTimeParts(
  utcMs: number,
  timeZone: string
): { localDate: string; hour: number; minute: number; second: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") {
      map[p.type] = p.value;
    }
  }
  const hourNum = Number(map.hour ?? "0") % 24;
  return {
    localDate: `${map.year}-${map.month}-${map.day}`,
    hour: hourNum,
    minute: Number(map.minute ?? "0"),
    second: Number(map.second ?? "0"),
  };
}

export function toLocalDateString(utcMs: number, timeZone: string): string {
  return getLocalDateAndTimeParts(utcMs, timeZone).localDate;
}

function getTimezoneOffsetMs(utcMs: number, timeZone: string): number {
  const p = getLocalDateAndTimeParts(utcMs, timeZone);
  const [y, m, d] = p.localDate.split("-").map(Number);
  const localAsUtc = Date.UTC(y, m - 1, d, p.hour, p.minute, p.second);
  return localAsUtc - Math.trunc(utcMs / 1000) * 1000;
}

/**
 * Resolves exact UTC millisecond boundaries [startUtcMs, endUtcMs) for a given
 * site local calendar day (`YYYY-MM-DD`) in `timeZone`.
 */
export function getLocalDayUtcBounds(
  ymd: string,
  timeZone: string
): { startUtcMs: number; endUtcMs: number } {
  const [y, m, d] = assertValidYmd(ymd);
  const nextYmd = addLocalDays(ymd, 1);
  const [ny, nm, nd] = nextYmd.split("-").map(Number);

  const resolveMidnight = (yy: number, mm: number, dd: number) => {
    const guess = Date.UTC(yy, mm - 1, dd, 0, 0, 0);
    const off1 = getTimezoneOffsetMs(guess, timeZone);
    const cand = guess - off1;
    const off2 = getTimezoneOffsetMs(cand, timeZone);
    return guess - off2;
  };

  return {
    startUtcMs: resolveMidnight(y, m, d),
    endUtcMs: resolveMidnight(ny, nm, nd),
  };
}

export function isDateInEra5ArchiveLagWindow(
  localDate: string,
  timeZone: string,
  referenceNowMs = Date.now()
): boolean {
  const todayLocal = toLocalDateString(referenceNowMs, timeZone);
  const settledCutoff = addLocalDays(todayLocal, -ERA5_ARCHIVE_LAG_DAYS);
  return localDate > settledCutoff;
}

export interface ParsedOpenMeteoDay {
  localDate: string;
  rainfallMm: number | null;
  precipitationHours?: number | null;
  dataSource: WeatherDataSource;
  fetchStatus: WeatherFetchStatus;
}

/**
 * Strictly parses an Open-Meteo daily response without EVER converting `null` or
 * missing entries into `0` ("no rain"). Any missing or null datum stays `null`
 * with `pending_archive` (if within lag window) or `failed`.
 */
export function parseOpenMeteoDailyResponse(params: {
  payload: unknown;
  requestedDates: string[];
  variable: "precipitation_sum" | "rain_sum";
  source: "era5_archive" | "forecast_past_days";
  timeZone: string;
  referenceNowMs?: number;
  treatFutureAsForecast?: boolean;
}): ParsedOpenMeteoDay[] {
  const {
    payload,
    requestedDates,
    variable,
    source,
    timeZone,
    referenceNowMs = Date.now(),
    treatFutureAsForecast = false,
  } = params;

  const byDate = new Map<string, number | null>();
  const hoursByDate = new Map<string, number | null>();
  if (payload && typeof payload === "object") {
    const daily = (payload as Record<string, unknown>).daily;
    if (daily && typeof daily === "object") {
      const times = (daily as Record<string, unknown>).time;
      const values = (daily as Record<string, unknown>)[variable];
      const hours = (daily as Record<string, unknown>).precipitation_hours;
      if (Array.isArray(times) && Array.isArray(values)) {
        const len = Math.min(times.length, values.length);
        for (let i = 0; i < len; i++) {
          const d = times[i];
          const v = values[i];
          if (typeof d === "string" && DATE_RE.test(d)) {
            if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
              byDate.set(d, Math.round(v * 100) / 100);
            } else {
              byDate.set(d, null);
            }
            if (Array.isArray(hours) && i < hours.length) {
              const h = hours[i];
              hoursByDate.set(
                d,
                typeof h === "number" && Number.isFinite(h) && h >= 0
                  ? Math.round(h * 10) / 10
                  : null
              );
            }
          }
        }
      }
    }
  }

  return requestedDates.map((localDate) => {
    const val = byDate.get(localDate) ?? null;
    const hours = hoursByDate.get(localDate);
    if (val !== null) {
      return {
        localDate,
        rainfallMm: val,
        ...(hours !== undefined ? { precipitationHours: hours } : {}),
        dataSource: source,
        fetchStatus: "success" as const,
      };
    }

    const inLag =
      treatFutureAsForecast
        ? false
        : isDateInEra5ArchiveLagWindow(localDate, timeZone, referenceNowMs);
    return {
      localDate,
      rainfallMm: null,
      ...(hours !== undefined ? { precipitationHours: null } : {}),
      dataSource: "unavailable" as const,
      fetchStatus: inLag ? ("pending_archive" as const) : ("failed" as const),
    };
  });
}

export function classifyWeatherThreshold(params: {
  rainfallMm: number | null;
  thresholdMm: number | null;
  fetchStatus: WeatherFetchStatus | null;
}): "threshold_exceeded" | "below_threshold" | "unavailable" | "unconfigured" {
  if (params.fetchStatus !== "success" || params.rainfallMm === null) {
    return "unavailable";
  }
  if (params.thresholdMm === null || !Number.isFinite(params.thresholdMm)) {
    return "unconfigured";
  }
  return params.rainfallMm >= params.thresholdMm
    ? "threshold_exceeded"
    : "below_threshold";
}
