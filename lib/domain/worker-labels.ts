import type { LocationStatus } from "@/lib/domain/types";

export function formatDistanceCompact(
  distanceMeters: number,
  radiusMeters?: number | null
): string {
  const formattedDistance =
    distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toFixed(1)} km`
      : `${Math.round(distanceMeters)}m`;

  if (radiusMeters === null || radiusMeters === undefined) {
    return formattedDistance;
  }

  return `${formattedDistance} / ${Math.round(radiusMeters)}m`;
}

export function formatWorkerLocationLabel(status: LocationStatus): string {
  switch (status) {
    case "inside":
      return "At site";
    case "borderline":
      return "Near site edge";
    case "outside":
      return "Away from site";
    case "poor_accuracy":
      return "Weak location signal";
    case "unavailable":
      return "Location not captured";
    default:
      return "Location needs checking";
  }
}

export function formatWorkerPlural(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
