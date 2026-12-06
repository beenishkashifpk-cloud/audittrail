import { describe, expect, it } from "vitest";
import {
  classifyGeofenceSignal,
  estimateClientPreviewDistanceMeters,
  formatCoordinates,
} from "@/lib/domain/geofence";

describe("Server-side PostGIS geofence classification", () => {
  it("marks clear inside-radius readings with good accuracy as inside", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: 12.5,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: 5.0,
      maxAcceptableGpsAccuracyMeters: 25,
      gpsBorderlineBandMeters: 10,
    });
    expect(res.locationStatus).toBe("inside");
  });

  it("flags borderline when inside radius but distance + accuracy overlaps boundary", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: 68,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: 12,
      maxAcceptableGpsAccuracyMeters: 25,
      gpsBorderlineBandMeters: null,
    });
    expect(res.locationStatus).toBe("borderline");
  });

  it("flags borderline when inside configured borderline band", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: 66,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: 3,
      maxAcceptableGpsAccuracyMeters: 25,
      gpsBorderlineBandMeters: 10,
    });
    expect(res.locationStatus).toBe("borderline");
  });

  it("flags poor_accuracy even if point appears inside radius", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: 10,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: 95,
      maxAcceptableGpsAccuracyMeters: null,
      gpsBorderlineBandMeters: null,
    });
    expect(res.locationStatus).toBe("poor_accuracy");
  });

  it("flags outside when measured distance exceeds site radius", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: 118.4,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: 6,
      maxAcceptableGpsAccuracyMeters: 25,
      gpsBorderlineBandMeters: null,
    });
    expect(res.locationStatus).toBe("outside");
  });

  it("flags unavailable when GPS coordinates were not supplied", () => {
    const res = classifyGeofenceSignal({
      distanceMeters: null,
      siteRadiusMeters: 75,
      gpsAccuracyMeters: null,
      maxAcceptableGpsAccuracyMeters: null,
      gpsBorderlineBandMeters: null,
    });
    expect(res.locationStatus).toBe("unavailable");
  });

  it("computes sane client advisory Haversine distances and formats coordinates", () => {
    expect(estimateClientPreviewDistanceMeters(33.6844, 73.0479, 33.6844, 73.0479)).toBe(0);
    // ~1 degree latitude ≈ 111.19 km
    const oneDeg = estimateClientPreviewDistanceMeters(33.0, 73.0, 34.0, 73.0);
    expect(oneDeg).toBeGreaterThan(110000);
    expect(oneDeg).toBeLessThan(112500);

    expect(formatCoordinates(34.0522, -118.2437)).toBe("34.0522° N, 118.2437° W");
    expect(formatCoordinates(-33.8688, 151.2093)).toBe("33.8688° S, 151.2093° E");
  });
});
