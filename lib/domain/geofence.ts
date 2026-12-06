import type { LocationStatus } from "./types";

export interface GeofenceEvaluationInput {
  distanceMeters: number | null;
  siteRadiusMeters: number;
  gpsAccuracyMeters: number | null;
  maxAcceptableGpsAccuracyMeters: number | null;
  gpsBorderlineBandMeters: number | null;
}

export interface GeofenceEvaluationResult {
  locationStatus: LocationStatus;
  explanation: string;
}

/**
 * Classifies server-computed PostGIS distance & browser GPS accuracy into an explicit
 * verification signal without inventing fixed site radii or unconfirmed thresholds.
 *
 * Security principle:
 * - distanceMeters MUST be computed server-side by PostGIS ST_Distance(GEOGRAPHY(POINT, 4326)).
 * - Poor accuracy or borderline readings are never presented as certain geofence passes.
 */
export function classifyGeofenceSignal(
  input: GeofenceEvaluationInput
): GeofenceEvaluationResult {
  const {
    distanceMeters,
    siteRadiusMeters,
    gpsAccuracyMeters,
    maxAcceptableGpsAccuracyMeters,
    gpsBorderlineBandMeters,
  } = input;

  if (distanceMeters === null || !Number.isFinite(distanceMeters)) {
    return {
      locationStatus: "unavailable",
      explanation:
        "GPS coordinates were unavailable at capture time. Flagged for manager manual review.",
    };
  }

  // Check explicit configured accuracy threshold first; if unconfirmed (null),
  // still flag readings whose uncertainty exceeds the entire configured site radius.
  if (
    gpsAccuracyMeters !== null &&
    Number.isFinite(gpsAccuracyMeters) &&
    ((maxAcceptableGpsAccuracyMeters !== null &&
      gpsAccuracyMeters > maxAcceptableGpsAccuracyMeters) ||
      gpsAccuracyMeters > siteRadiusMeters)
  ) {
    return {
      locationStatus: "poor_accuracy",
      explanation: `Reported GPS accuracy (±${gpsAccuracyMeters.toFixed(1)}m) is too coarse to verify the ${siteRadiusMeters}m site radius reliably.`,
    };
  }

  if (distanceMeters > siteRadiusMeters) {
    return {
      locationStatus: "outside",
      explanation: `Measured server distance (${distanceMeters.toFixed(1)}m) exceeds the configured ${siteRadiusMeters}m site radius.`,
    };
  }

  // Flag borderline if within the project's configured borderline band OR if
  // distance + reported GPS error radius extends outside the configured site radius.
  const withinConfiguredBorderline =
    gpsBorderlineBandMeters !== null &&
    gpsBorderlineBandMeters > 0 &&
    distanceMeters >= Math.max(0, siteRadiusMeters - gpsBorderlineBandMeters);

  const accuracyOverlapsBoundary =
    gpsAccuracyMeters !== null &&
    Number.isFinite(gpsAccuracyMeters) &&
    distanceMeters + gpsAccuracyMeters > siteRadiusMeters;

  if (withinConfiguredBorderline || accuracyOverlapsBoundary) {
    return {
      locationStatus: "borderline",
      explanation: `Measured distance (${distanceMeters.toFixed(1)}m) is near the ${siteRadiusMeters}m boundary given GPS accuracy. Flagged for manager review.`,
    };
  }

  return {
    locationStatus: "inside",
    explanation: `Measured distance (${distanceMeters.toFixed(1)}m) is within the configured ${siteRadiusMeters}m site radius.`,
  };
}

/**
 * Advisory-only client Haversine estimate for immediate worker UX feedback.
 * NEVER sent to or trusted by the server; authoritative distance is always PostGIS.
 */
export function estimateClientPreviewDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function formatCoordinates(lat: number, lon: number): string {
  const latDir = lat >= 0 ? "N" : "S";
  const lonDir = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lon).toFixed(4)}° ${lonDir}`;
}
