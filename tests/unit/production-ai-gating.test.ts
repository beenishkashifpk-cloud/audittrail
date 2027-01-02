import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockUsePathname = vi.fn(() => "/manager");
const mockCreateServerSupabaseClient = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => mockUsePathname(),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

import {
  AI_LIMITATIONS_NOTE,
  DEFAULT_AI_MODEL_ID,
} from "@/lib/domain/ai-evidence";
import type { ManagerSubmissionDetail } from "@/lib/domain/reviews";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import { getSubmissionAiEvidenceSummary } from "@/lib/server/ai-evidence";
import { ManagerDashboardClient } from "@/components/manager/manager-dashboard-client";
import { EvidenceInspectorClient } from "@/components/manager/evidence-inspector-client";

const originalEnv = { ...process.env };

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

afterEach(() => {
  process.env = { ...originalEnv };
  vi.clearAllMocks();
});

describe("Production AI feature separation & gating (Option A)", () => {
  it("reports isAiEvidenceFeatureActive() true only when AI_EVIDENCE_ENABLED='true' and Cloudflare credentials exist", () => {
    delete process.env.AI_EVIDENCE_ENABLED;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    expect(isAiEvidenceFeatureActive()).toBe(false);

    process.env.AI_EVIDENCE_ENABLED = "true";
    expect(isAiEvidenceFeatureActive()).toBe(false);

    process.env.AI_EVIDENCE_ENABLED = "false";
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc-123";
    process.env.CLOUDFLARE_API_TOKEN = "tok-123";
    expect(isAiEvidenceFeatureActive()).toBe(false);

    process.env.AI_EVIDENCE_ENABLED = "true";
    expect(isAiEvidenceFeatureActive()).toBe(true);
  });

  it("short-circuits getSubmissionAiEvidenceSummary() without DB queries when AI is disabled or unconfigured", async () => {
    delete process.env.AI_EVIDENCE_ENABLED;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;

    const summary = await getSubmissionAiEvidenceSummary({
      submissionId: "11111111-1111-4111-8111-111111111111",
    });

    expect(summary.enabled).toBe(false);
    expect(summary.configured).toBe(false);
    expect(summary.current).toBeNull();
    expect(summary.history).toEqual([]);
    expect(mockCreateServerSupabaseClient).not.toHaveBeenCalled();
    expect(mockCreateAdminSupabaseClient).not.toHaveBeenCalled();
  });

  it("hides AI Photo Insights on ManagerDashboardClient when showAiInsights is false and shows it when true", () => {
    const baseProps = {
      userName: "Manager User",
      userEmail: "manager@example.com",
      authorizedRoles: ["Manager"],
      metrics: {
        needsReview: 0,
        itemsToCheck: 0,
        hasFailedChecks: false,
        approvedSubmissions: 0,
        activeProjects: 1,
      },
      projects: [],
      hasAnyProjects: true,
      reviewItems: [],
      aiInsights: [],
      milestonesNeedingAttention: [],
      recentActivity: [],
    };

    const hiddenHtml = renderToStaticMarkup(
      React.createElement(ManagerDashboardClient, {
        ...baseProps,
        showAiInsights: false,
      })
    );
    expect(hiddenHtml).not.toContain("AI Photo Insights");
    expect(hiddenHtml).not.toContain("No saved AI photo notes yet");

    const shownHtml = renderToStaticMarkup(
      React.createElement(ManagerDashboardClient, {
        ...baseProps,
        showAiInsights: true,
      })
    );
    expect(shownHtml).toContain("AI Photo Insights");
    expect(shownHtml).toContain("No saved AI photo notes yet");
  });

  it("hides AiEvidencePanel in EvidenceInspectorClient when disabled/unconfigured and renders it when active", () => {
    mockUsePathname.mockReturnValue("/manager/reviews/11111111-1111-4111-8111-111111111111");

    const makeDetail = (
      enabled: boolean,
      configured: boolean
    ): ManagerSubmissionDetail => ({
      submissionId: "11111111-1111-4111-8111-111111111111",
      shortCode: "SUB-1111",
      project: { id: "22222222-2222-4222-8222-222222222222", name: "Solar", code: "S1" },
      site: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Site A",
        address: null,
        timezone: "UTC",
        radiusMeters: 150,
        latitude: null,
        longitude: null,
      },
      milestone: {
        id: "44444444-4444-4444-8444-444444444444",
        title: "Inverter Mounting",
        description: "Mount inverter",
        dueAt: "2027-01-05T12:00:00Z",
        status: "submitted",
        submissionCount: 1,
        reviewedAt: null,
        reviewedByName: null,
        reviewNotes: null,
      },
      worker: { id: "55555555-5555-4555-8555-555555555555", fullName: "Worker", email: "w@example.com" },
      attemptNumber: 1,
      mimeType: "image/jpeg",
      fileSizeBytes: 1024,
      imageWidth: 800,
      imageHeight: 600,
      signedImageUrl: null,
      signedUrlExpiresInSeconds: 120,
      signedUrlError: null,
      reviewStatus: "pending_review",
      systemVerificationStatus: "passed",
      workerNotes: null,
      telemetry: {
        capturedAt: "2027-01-02T10:00:00Z",
        receivedAt: "2027-01-02T10:01:00Z",
        capturedLatitude: null,
        capturedLongitude: null,
        gpsAccuracyMeters: 12,
        distanceFromSiteMeters: 25,
        locationStatus: "inside",
      },
      integrity: {
        sha256: "a".repeat(64),
        phashHex: "0000000000000000",
        phashVersion: "dct64-v1",
        duplicateStatus: "none",
        duplicateSimilarityPercent: null,
        duplicateHammingDistance: null,
        duplicateCheckScope: "project",
        configuredPhashThreshold: 8,
        duplicateNotice: {
          tone: "verified",
          headline: "No repeat found",
          body: "Photo does not match any earlier uploads.",
        },
        matchedEvidence: null,
      },
      policy: {
        allowManagerSelfApproval: false,
        canDecide: true,
        decisionDisabledReason: null,
        selfApprovalBlocked: false,
      },
      attempts: [],
      auditHistory: [],
      aiEvidence: {
        configured,
        enabled,
        activeModelId: DEFAULT_AI_MODEL_ID,
        dailyLimit: 40,
        dailyUsed: 0,
        dailyRemaining: 40,
        unavailableReason: enabled && configured ? null : "Turned off",
        limitationsNote: AI_LIMITATIONS_NOTE,
        current: null,
        history: [],
      },
    });

    const hiddenHtml = renderToStaticMarkup(
      React.createElement(EvidenceInspectorClient, {
        userName: "Manager",
        userEmail: "m@example.com",
        authorizedRoles: ["Manager"],
        pendingReviewCount: 1,
        initialDetail: makeDetail(false, false),
      })
    );
    expect(hiddenHtml).not.toContain("AI photo check");
    expect(hiddenHtml).not.toContain("AI inspection not active");

    const shownHtml = renderToStaticMarkup(
      React.createElement(EvidenceInspectorClient, {
        userName: "Manager",
        userEmail: "m@example.com",
        authorizedRoles: ["Manager"],
        pendingReviewCount: 1,
        initialDetail: makeDetail(true, true),
      })
    );
    expect(shownHtml).toContain("AI photo check");
    expect(shownHtml).toContain("Check photo");
    expect(shownHtml).toContain("Advice only");

    const managerPage = readRepoFile("app/manager/page.tsx");
    expect(managerPage).toContain("isAiEvidenceFeatureActive()");
    expect(managerPage).toContain("showAiInsights={showAiInsights}");
  });
});
