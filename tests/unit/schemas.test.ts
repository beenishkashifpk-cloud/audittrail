import { describe, expect, it } from "vitest";
import {
  createSiteSchema,
  reviewDecisionSchema,
  signUpSchema,
} from "@/lib/domain/schemas";

describe("Domain Zod schemas (allow-listing & validation)", () => {
  it("rejects rejection decisions without a meaningful reason", () => {
    const res = reviewDecisionSchema.safeParse({
      milestoneId: "11111111-1111-4111-8111-111111111111",
      submissionId: "22222222-2222-4222-8222-222222222222",
      decision: "rejected",
      reason: "  ",
      idempotencyKey: "review-key-123456",
    });
    expect(res.success).toBe(false);
  });

  it("accepts approval decisions with empty reason and valid idempotency key", () => {
    const res = reviewDecisionSchema.safeParse({
      milestoneId: "11111111-1111-4111-8111-111111111111",
      submissionId: "22222222-2222-4222-8222-222222222222",
      decision: "approved",
      idempotencyKey: "review-key-123456",
    });
    expect(res.success).toBe(true);
  });

  it("strips unknown privileged fields from signUpSchema (anti-mass-assignment)", () => {
    const res = signUpSchema.safeParse({
      fullName: "Rida Hassan",
      email: "rida@example.com",
      password: "StrongPassword123!",
      role: "manager",
      account_role: "admin",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect("role" in res.data).toBe(false);
      expect("account_role" in res.data).toBe(false);
    }
  });

  it("validates site coordinates and positive geofence radius", () => {
    const badLat = createSiteSchema.safeParse({
      projectId: "11111111-1111-4111-8111-111111111111",
      name: "Solar Roof A",
      latitude: 95,
      longitude: 73.04,
      radiusMeters: 50,
      timezone: "Asia/Karachi",
    });
    expect(badLat.success).toBe(false);

    const zeroRadius = createSiteSchema.safeParse({
      projectId: "11111111-1111-4111-8111-111111111111",
      name: "Solar Roof A",
      latitude: 33.68,
      longitude: 73.04,
      radiusMeters: 0,
      timezone: "Asia/Karachi",
    });
    expect(zeroRadius.success).toBe(false);
  });
});
