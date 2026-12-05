import { describe, expect, it } from "vitest";
import {
  canSubmitForMilestone,
  canTransitionMilestone,
  createSafeDefaultPolicy,
  getMissingPenaltyRuleFields,
} from "@/lib/domain/state-machine";

describe("Milestone state machine", () => {
  it("allows valid lifecycle transitions", () => {
    expect(canTransitionMilestone("pending", "submitted")).toBe(true);
    expect(canTransitionMilestone("submitted", "approved")).toBe(true);
    expect(canTransitionMilestone("submitted", "rejected")).toBe(true);
    expect(canTransitionMilestone("rejected", "submitted")).toBe(true);
  });

  it("blocks invalid and terminal transitions", () => {
    expect(canTransitionMilestone("pending", "approved")).toBe(false);
    expect(canTransitionMilestone("pending", "rejected")).toBe(false);
    expect(canTransitionMilestone("approved", "submitted")).toBe(false);
    expect(canTransitionMilestone("approved", "rejected")).toBe(false);
    expect(canTransitionMilestone("rejected", "approved")).toBe(false);
  });

  it("enforces submission eligibility and optional resubmission cap", () => {
    expect(
      canSubmitForMilestone({
        status: "pending",
        submissionCount: 0,
        maxResubmissions: null,
      }).allowed
    ).toBe(true);

    expect(
      canSubmitForMilestone({
        status: "submitted",
        submissionCount: 1,
        maxResubmissions: 3,
      }).allowed
    ).toBe(false);

    expect(
      canSubmitForMilestone({
        status: "approved",
        submissionCount: 1,
        maxResubmissions: 3,
      }).allowed
    ).toBe(false);

    expect(
      canSubmitForMilestone({
        status: "rejected",
        submissionCount: 2,
        maxResubmissions: 1,
      }).allowed
    ).toBe(false);

    expect(
      canSubmitForMilestone({
        status: "rejected",
        submissionCount: 1,
        maxResubmissions: 1,
      }).allowed
    ).toBe(true);
  });

  it("creates safe default policies with penalty enforcement disabled and unconfirmed rules null", () => {
    const policy = createSafeDefaultPolicy("11111111-1111-4111-8111-111111111111");
    expect(policy.penalty_enforcement_enabled).toBe(false);
    expect(policy.penalty_rate_per_day).toBeNull();
    expect(policy.rain_threshold_mm).toBeNull();
    expect(policy.default_site_radius_meters).toBeNull();
    expect(policy.phash_hamming_threshold).toBeNull();
    expect(policy.weather_archive_lag_policy).toBe("manual_review");
    expect(policy.allow_manager_self_approval).toBe(false);
    expect(policy.client_can_view_gps).toBe(false);
    expect(policy.client_can_view_penalties).toBe(false);

    expect(getMissingPenaltyRuleFields(policy)).toEqual([
      "penalty_currency",
      "penalty_rate_per_day",
      "rain_weather_variable",
      "rain_threshold_mm",
      "deadline_day_mode",
      "resubmission_clock_policy",
    ]);
  });
});
