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
      return "Inside site area";
    case "borderline":
      return "Near site edge";
    case "outside":
      return "Outside site area";
    case "poor_accuracy":
      return "Weak GPS signal";
    case "unavailable":
      return "Location unavailable";
    default:
      return "Needs location check";
  }
}

export function formatWorkerPlural(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
