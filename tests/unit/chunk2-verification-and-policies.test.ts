import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  createSafeDefaultPolicy,
  deriveSystemVerificationStatus,
  getMissingPenaltyRuleFields,
} from "@/lib/domain/state-machine";
import {
  addProjectMemberSchema,
  updateProjectPolicySchema,
} from "@/lib/domain/schemas";

const migration3 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0003_site_helpers_and_views.sql"),
  "utf8"
);

describe("Chunk 2 Verification Status, Policies & PostGIS Site RPC Invariants", () => {
  it("strictly separates system verification outcomes (exact vs similar vs GPS)", () => {
    // Exact SHA-256 duplicate or outside radius => failed
    expect(
      deriveSystemVerificationStatus({
        locationStatus: "inside",
        duplicateStatus: "exact_match",
      })
    ).toBe("failed");

    expect(
      deriveSystemVerificationStatus({
        locationStatus: "outside",
        duplicateStatus: "none",
      })
    ).toBe("failed");

    // Perceptual similarity flags needs_review for human judgment, never auto-fail/fraud
    expect(
      deriveSystemVerificationStatus({
        locationStatus: "inside",
        duplicateStatus: "similar_match",
      })
    ).toBe("needs_review");

    // Borderline / low accuracy / unavailable GPS => needs_review
    expect(
      deriveSystemVerificationStatus({
        locationStatus: "borderline",
        duplicateStatus: "none",
      })
    ).toBe("needs_review");

    expect(
      deriveSystemVerificationStatus({
        locationStatus: "unavailable",
        duplicateStatus: "none",
      })
    ).toBe("needs_review");

    // Clean inside + no reuse => passed (still requires human Manager approval!)
    expect(
      deriveSystemVerificationStatus({
        locationStatus: "inside",
        duplicateStatus: "none",
      })
    ).toBe("passed");
  });

  it("blocks penalty enforcement until all required business rules are explicitly set", () => {
    const policy = createSafeDefaultPolicy("11111111-1111-4111-8111-111111111111");
    expect(getMissingPenaltyRuleFields(policy).length).toBeGreaterThan(0);

    const completed = {
      ...policy,
      penalty_currency: "PKR",
      penalty_rate_per_day: 5000,
      rain_weather_variable: "precipitation_sum" as const,
      rain_threshold_mm: 15,
      deadline_day_mode: "calendar_days" as const,
      resubmission_clock_policy: "final_approved_submission" as const,
    };
    expect(getMissingPenaltyRuleFields(completed)).toEqual([]);
  });

  it("allow-lists member roles and policy updates strictly via Zod", () => {
    expect(
      addProjectMemberSchema.safeParse({
        email: "worker@example.com",
        role: "superadmin",
      }).success
    ).toBe(false);

    expect(
      addProjectMemberSchema.safeParse({
        email: "worker@example.com",
        role: "worker",
      }).success
    ).toBe(true);

    expect(
      updateProjectPolicySchema.safeParse({
        phash_hamming_threshold: 99,
      }).success
    ).toBe(false);
  });

  it("enforces PostGIS ST_X=longitude, ST_Y=latitude, and ST_MakePoint(lon, lat) in migration 0003", () => {
    expect(migration3).toContain("ST_Y(s.location::geometry) AS latitude");
    expect(migration3).toContain("ST_X(s.location::geometry) AS longitude");
    expect(migration3).toContain(
      "ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography"
    );
  });
});
