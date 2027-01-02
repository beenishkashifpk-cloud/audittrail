import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCountTotalDailyAiCalls = vi.fn();
const mockInvokeCloudflareAi = vi.fn();
const mockRecordAiProviderCall = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/client",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/server/cloudflare-ai", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/server/cloudflare-ai")
  >("@/lib/server/cloudflare-ai");
  return {
    ...actual,
    countTotalDailyAiCalls: (...args: unknown[]) =>
      mockCountTotalDailyAiCalls(...args),
    invokeCloudflareAi: (...args: unknown[]) => mockInvokeCloudflareAi(...args),
    recordAiProviderCall: (...args: unknown[]) =>
      mockRecordAiProviderCall(...args),
  };
});

import * as progressRoute from "@/app/api/ai/client/progress-summary/route";
import * as milestoneRoute from "@/app/api/ai/client/milestone-update/route";
import * as assistantRoute from "@/app/api/ai/client/assistant/route";
import * as weeklyRoute from "@/app/api/ai/client/weekly-update/route";
import {
  CLIENT_ASSISTANT_STARTER_QUESTIONS,
  resolveSafeClientActions,
} from "@/lib/domain/client-ai";
import type { ClientPortalOverview } from "@/lib/domain/client-portal";
import {
  askClientProjectAssistant,
  runClientMilestoneUpdate,
  runClientProjectProgressSummary,
  runClientWeeklyProjectUpdate,
} from "@/lib/server/client-ai";
import { AI_CLIENT_QUOTA_ENDPOINT } from "@/lib/server/cloudflare-ai";
import { ClientAiHub } from "@/components/client/client-ai-hub";
import { ClientDashboardClient } from "@/components/client/client-dashboard-client";
import { ClientMilestoneAiCard } from "@/components/client/client-milestone-ai-panel";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const SITE_A = "33333333-3333-4333-8333-333333333331";
const MILESTONE_A1 = "44444444-4444-4444-8444-444444444441";
const MILESTONE_A2 = "44444444-4444-4444-8444-444444444442";
const MILESTONE_B1 = "44444444-4444-4444-8444-444444444449";
const SUB_A1 = "55555555-5555-4555-8555-555555555551";
const SUB_B1 = "55555555-5555-4555-8555-555555555559";
const CLIENT_USER = "66666666-6666-4666-8666-666666666661";
const WORKER_USER = "77777777-7777-4777-8777-777777777771";

const originalEnv = { ...process.env };

function makeBuilder(result: { data: unknown; error?: unknown }) {
  const payload = { data: result.data, error: result.error ?? null };
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) {
    builder[m] = vi.fn(() => builder);
  }
  builder.maybeSingle = vi.fn(async () => payload);
  builder.then = (onFulfilled: (v: unknown) => unknown) =>
    Promise.resolve(payload).then(onFulfilled);
  return builder;
}

function setupMockClientData(options?: {
  penaltiesVisible?: boolean;
  emptyWeek?: boolean;
}) {
  const nowIso = new Date().toISOString();
  const oldIso = "2025-01-10T12:00:00Z";
  const approvedDate = options?.emptyWeek ? oldIso : nowIso;

  const serverFromSpy = vi.fn((table: string) => {
    if (table === "projects") {
      return makeBuilder({
        data: [
          {
            id: PROJECT_A,
            name: "Greenfield Solar Plant",
            code: "GF-100",
            description: "INTERNAL_NOTE: Main array and inverter installation",
            status: "active",
          },
        ],
      });
    }
    if (table === "penalty_assessments") {
      return makeBuilder({
        data: options?.penaltiesVisible
          ? [
              {
                project_id: PROJECT_A,
                milestone_id: MILESTONE_A2,
                status: "computed",
                rain_exempt_days: 2,
                override_reason: "SECRET_MANAGER_OVERRIDE_NOTE",
                computed_amount: 9999,
              },
              {
                project_id: PROJECT_A,
                milestone_id: MILESTONE_A1,
                status: "disabled_unconfirmed",
                rain_exempt_days: 5,
              },
            ]
          : [],
      });
    }
    return makeBuilder({ data: [] });
  });

  const serverRpcSpy = vi.fn(async (fn: string, args: { p_project_id: string }) => {
    if (args.p_project_id !== PROJECT_A) {
      return { data: [], error: null };
    }
    if (fn === "get_project_sites") {
      return {
        data: [
          {
            id: SITE_A,
            project_id: PROJECT_A,
            name: "Lahore Roof North",
            address: "Industrial Estate",
            notes: "SECRET_SITE_ACCESS_CODE_4421",
            latitude: 31.5204,
            longitude: 74.3587,
            radius_meters: 150,
            timezone: "Asia/Karachi",
          },
        ],
        error: null,
      };
    }
    if (fn === "get_client_project_milestones") {
      return {
        data: [
          {
            id: MILESTONE_A1,
            project_id: PROJECT_A,
            site_id: SITE_A,
            title: "Inverter Mounting",
            description: "Install grid-tied inverters on north wall",
            due_at: "2027-01-15T00:00:00Z",
            status: "approved",
            approved_submission_id: SUB_A1,
            reviewed_at: approvedDate,
          },
          {
            id: MILESTONE_A2,
            project_id: PROJECT_A,
            site_id: SITE_A,
            title: "DC String Wiring",
            description: null,
            due_at: "2027-01-25T00:00:00Z",
            status: "pending",
            approved_submission_id: null,
            reviewed_at: null,
          },
        ],
        error: null,
      };
    }
    if (fn === "get_client_project_policies") {
      return {
        data: [
          {
            project_id: PROJECT_A,
            client_can_view_gps: true,
            client_can_view_duplicate_flags: true,
            client_can_view_penalties: Boolean(options?.penaltiesVisible),
          },
        ],
        error: null,
      };
    }
    return { data: [], error: null };
  });

  const adminRpcSpy = vi.fn(async () => ({
    data: [
      {
        submission_id: SUB_A1,
        project_id: PROJECT_A,
        milestone_id: MILESTONE_A1,
        milestone_title: "Inverter Mounting",
        milestone_due_at: "2027-01-15T00:00:00Z",
        site_id: SITE_A,
        site_name: "Lahore Roof North",
        site_timezone: "Asia/Karachi",
        storage_path: `${PROJECT_A}/private/raw-evidence.jpg`,
        mime_type: "image/jpeg",
        image_width: 1200,
        image_height: 900,
        received_at: approvedDate,
        approved_at: approvedDate,
        location_status: "outside",
        distance_from_site_meters: 274000,
        duplicate_status: "similar_match",
      },
    ],
    error: null,
  }));

  mockCreateServerSupabaseClient.mockResolvedValue({
    from: serverFromSpy,
    rpc: serverRpcSpy,
  });
  mockCreateAdminSupabaseClient.mockReturnValue({
    rpc: adminRpcSpy,
  });

  return { serverFromSpy, serverRpcSpy, adminRpcSpy };
}

function makeSampleOverview(): ClientPortalOverview {
  return {
    projects: [
      {
        id: PROJECT_A,
        name: "Greenfield Solar Plant",
        code: "GF-100",
        description: "Commercial solar array",
        status: "active",
        siteCount: 1,
        sites: [
          {
            id: SITE_A,
            projectId: PROJECT_A,
            name: "Lahore Roof North",
            address: null,
            timezone: "Asia/Karachi",
          },
        ],
        progress: {
          totalMilestones: 2,
          completedMilestones: 1,
          pendingMilestones: 1,
          progressPercent: 50,
        },
        approvedEvidenceCount: 1,
        latestApprovedAt: "2027-01-02T10:00:00Z",
        nextMilestoneDueAt: "2027-01-25T00:00:00Z",
        penaltiesVisible: false,
        recordedPenaltiesCount: 0,
      },
    ],
    selectedProjectId: PROJECT_A,
    milestones: [
      {
        id: MILESTONE_A1,
        projectId: PROJECT_A,
        projectName: "Greenfield Solar Plant",
        siteId: SITE_A,
        siteName: "Lahore Roof North",
        title: "Inverter Mounting",
        dueAt: "2027-01-15T00:00:00Z",
        status: "approved",
        approvedAt: "2027-01-02T10:00:00Z",
        approvedSubmissionId: SUB_A1,
      },
      {
        id: MILESTONE_A2,
        projectId: PROJECT_A,
        projectName: "Greenfield Solar Plant",
        siteId: SITE_A,
        siteName: "Lahore Roof North",
        title: "DC String Wiring",
        dueAt: "2027-01-25T00:00:00Z",
        status: "pending",
        approvedAt: null,
        approvedSubmissionId: null,
      },
    ],
    approvedEvidence: [
      {
        submissionId: SUB_A1,
        projectId: PROJECT_A,
        projectName: "Greenfield Solar Plant",
        projectCode: "GF-100",
        milestoneId: MILESTONE_A1,
        milestoneTitle: "Inverter Mounting",
        milestoneDueAt: "2027-01-15T00:00:00Z",
        siteId: SITE_A,
        siteName: "Lahore Roof North",
        siteTimezone: "Asia/Karachi",
        mimeType: "image/jpeg",
        imageWidth: 1200,
        imageHeight: 900,
        receivedAt: "2027-01-02T09:00:00Z",
        approvedAt: "2027-01-02T10:00:00Z",
        signedImageUrl: null,
        signedUrlExpiresInSeconds: 120,
        locationStatus: null,
        distanceFromSiteMeters: null,
        duplicateStatus: null,
      },
    ],
    recentActivity: [
      {
        id: SUB_A1,
        projectId: PROJECT_A,
        projectName: "Greenfield Solar Plant",
        siteName: "Lahore Roof North",
        milestoneTitle: "Inverter Mounting",
        submissionId: SUB_A1,
        approvedAt: "2027-01-02T10:00:00Z",
      },
    ],
    aggregate: {
      assignedProjects: 1,
      totalMilestones: 2,
      completedMilestones: 1,
      pendingMilestones: 1,
      approvedEvidenceCount: 1,
      overallProgressPercent: 50,
    },
  };
}

describe("Client AI Assistant — Features A–D, privacy, IDOR, rate limits & UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      AI_EVIDENCE_ENABLED: "true",
      CLOUDFLARE_ACCOUNT_ID: "cf-acct-test",
      CLOUDFLARE_API_TOKEN: "cf-secret-token-never-expose",
      AI_DAILY_CALL_LIMIT: "40",
    };
    mockCheckRateLimit.mockResolvedValue({ allowed: true, unavailable: false });
    mockCountTotalDailyAiCalls.mockResolvedValue(2);
    mockRecordAiProviderCall.mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("enforces same-origin (403), unauthenticated (401), bad input (400), worker blocking (403), and cross-client IDOR blocking (403/404) across all 4 routes", async () => {
    // 1. Cross-origin blocked -> 403
    const crossOriginReq = new Request(
      "https://audittrail.test/api/ai/client/progress-summary",
      {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          host: "audittrail.test",
          "content-type": "application/json",
        },
        body: "{}",
      }
    );
    expect((await progressRoute.POST(crossOriginReq)).status).toBe(403);

    // 2. Unauthenticated -> 401 across all 4 endpoints
    mockGetAuthenticatedContext.mockResolvedValue(null);
    const sameOriginHeaders = {
      origin: "https://audittrail.test",
      host: "audittrail.test",
      "content-type": "application/json",
    };
    expect(
      (
        await progressRoute.POST(
          new Request("https://audittrail.test/api/ai/client/progress-summary", {
            method: "POST",
            headers: sameOriginHeaders,
            body: "{}",
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await milestoneRoute.POST(
          new Request("https://audittrail.test/api/ai/client/milestone-update", {
            method: "POST",
            headers: sameOriginHeaders,
            body: JSON.stringify({ milestoneId: MILESTONE_A1 }),
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await assistantRoute.POST(
          new Request("https://audittrail.test/api/ai/client/assistant", {
            method: "POST",
            headers: sameOriginHeaders,
            body: JSON.stringify({ question: "What is my progress?" }),
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await weeklyRoute.POST(
          new Request("https://audittrail.test/api/ai/client/weekly-update", {
            method: "POST",
            headers: sameOriginHeaders,
            body: "{}",
          })
        )
      ).status
    ).toBe(401);

    // 3. Invalid JSON / Zod validation -> 400
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: CLIENT_USER,
      email: "client@example.com",
      profile: null,
    });
    expect(
      (
        await assistantRoute.POST(
          new Request("https://audittrail.test/api/ai/client/assistant", {
            method: "POST",
            headers: sameOriginHeaders,
            body: JSON.stringify({ question: "hi" }),
          })
        )
      ).status
    ).toBe(400);

    // 4. Worker-only user blocked from all Client AI features -> 403
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: WORKER_USER,
      email: "worker@example.com",
      profile: null,
    });
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    const workerProgressRes = await progressRoute.POST(
      new Request("https://audittrail.test/api/client/ai/progress-summary", {
        method: "POST",
        headers: sameOriginHeaders,
        body: "{}",
      })
    );
    expect(workerProgressRes.status).toBe(403);

    // 5. Client A cannot query Client B's projectId (403) or Client B's milestoneId (404)
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: CLIENT_USER,
      email: "client@example.com",
      profile: null,
    });
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);
    setupMockClientData();

    const idorProjectRes = await progressRoute.POST(
      new Request("https://audittrail.test/api/client/ai/progress-summary", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ projectId: PROJECT_B }),
      })
    );
    expect(idorProjectRes.status).toBe(403);
    expect((await idorProjectRes.json()).code).toBe("FORBIDDEN_PROJECT");

    const idorWeeklyRes = await weeklyRoute.POST(
      new Request("https://audittrail.test/api/client/ai/weekly-update", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ projectId: PROJECT_B }),
      })
    );
    expect(idorWeeklyRes.status).toBe(403);

    const idorMilestoneRes = await milestoneRoute.POST(
      new Request("https://audittrail.test/api/client/ai/milestone-update", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ milestoneId: MILESTONE_B1 }),
      })
    );
    expect(idorMilestoneRes.status).toBe(404);
    expect((await idorMilestoneRes.json()).code).toBe("MILESTONE_NOT_FOUND");
  });

  it("redacts sensitive GPS, storage paths, duplicate flags, internal notes, and private override reasons from Client AI queries & prompts", async () => {
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);
    const { serverFromSpy } = setupMockClientData({ penaltiesVisible: true });

    let capturedPromptPayload = "";
    mockInvokeCloudflareAi.mockImplementationOnce(async (args) => {
      capturedPromptPayload = JSON.stringify(args.messages);
      return {
        ok: true,
        httpStatus: 200,
        errorCode: null,
        textOutput: JSON.stringify({
          headline: "1 of 2 milestones completed (50%) on Greenfield Solar Plant.",
          overall_progress_summary:
            "One milestone is approved with one approved site photo published.",
          completed_milestones_summary: "Inverter Mounting is completed.",
          current_and_upcoming_summary:
            "DC String Wiring is currently in progress toward target date 2027-01-25.",
          delays_and_changes_summary:
            "1 confirmed schedule update is recorded with weather adjustments.",
          what_to_expect_next: [
            "Work continues on DC String Wiring prior to review.",
          ],
          data_confidence_note: "Based on confirmed client records.",
          insufficient_data: false,
        }),
        inputTokens: 150,
        outputTokens: 110,
        reasoningTokens: null,
        measuredNeurons: 5,
        latencyMs: 320,
        returnedModel: "@cf/google/gemma-4-26b-a4b-it",
      };
    });

    const res = await runClientProjectProgressSummary({
      actorId: CLIENT_USER,
      projectId: PROJECT_A,
      forceRegenerate: true,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.available).toBe(true);
    expect(res.data.snapshot.progressPercent).toBe(50);
    expect(res.data.snapshot.confirmedDelayCount).toBe(1);
    expect(res.data.snapshot.projectDescription).toBe(
      "Main array and inverter installation"
    );

    // Must never query raw base tables protected by migration 0013 or internal tables
    expect(serverFromSpy).not.toHaveBeenCalledWith("sites");
    expect(serverFromSpy).not.toHaveBeenCalledWith("milestones");
    expect(serverFromSpy).not.toHaveBeenCalledWith("project_policies");
    expect(serverFromSpy).not.toHaveBeenCalledWith("submissions");
    expect(serverFromSpy).not.toHaveBeenCalledWith("ai_evidence_analyses");
    expect(serverFromSpy).not.toHaveBeenCalledWith("ai_intelligence_reports");

    // Must NEVER leak storage paths, GPS coords, duplicate flags, site notes, or override reasons
    expect(capturedPromptPayload).not.toContain("raw-evidence.jpg");
    expect(capturedPromptPayload).not.toContain("31.5204");
    expect(capturedPromptPayload).not.toContain("74.3587");
    expect(capturedPromptPayload).not.toContain("274000");
    expect(capturedPromptPayload).not.toContain("similar_match");
    expect(capturedPromptPayload).not.toContain("SECRET_SITE_ACCESS_CODE_4421");
    expect(capturedPromptPayload).not.toContain("SECRET_MANAGER_OVERRIDE_NOTE");
    expect(capturedPromptPayload).not.toContain("INTERNAL_NOTE");

    expect(mockRecordAiProviderCall).toHaveBeenCalledWith(
      CLIENT_USER,
      AI_CLIENT_QUOTA_ENDPOINT
    );
  });

  it("handles Feature B Milestone Updates, Feature C safe action links, Feature D empty weekly activity, and graceful AI fallbacks", async () => {
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJECT_A, role: "client" },
    ]);
    setupMockClientData({ penaltiesVisible: false, emptyWeek: true });

    // Feature B: pending milestone returns honest status without claiming completion
    mockInvokeCloudflareAi.mockResolvedValueOnce({
      ok: true,
      httpStatus: 200,
      errorCode: null,
      textOutput: JSON.stringify({
        what_milestone_involves: "DC String Wiring at Lahore Roof North.",
        current_status_explanation:
          "This milestone is currently in progress and has not been marked approved yet.",
        what_is_completed: "No verified completion is approved for this stage yet.",
        what_remains: "Final wiring completion and Project Manager review.",
        delay_or_change_note: "No confirmed delays are recorded for this stage.",
        next_expected_step: "Your Project Manager will review work upon submission.",
        missing_information_note:
          "Detailed technical scope notes are not listed on this stage.",
      }),
    });

    const mRes = await runClientMilestoneUpdate({
      actorId: CLIENT_USER,
      milestoneId: MILESTONE_A2,
      forceRegenerate: true,
    });
    expect(mRes.ok).toBe(true);
    if (mRes.ok) {
      expect(mRes.data.milestone.status).toBe("pending");
      expect(mRes.data.aiUpdate?.missing_information_note).toContain("not listed");
    }

    // Feature C: Action links filter out any cross-project UUIDs or fake URLs
    const safeLinks = resolveSafeClientActions({
      rawTargets: [
        {
          label: "View My Approved Photos",
          destination: "approved_photos",
          project_id: PROJECT_A,
        },
        {
          label: "View Photo",
          destination: "approved_photo_detail",
          submission_id: SUB_B1, // unauthorized submission -> falls back cleanly to /client/evidence
        },
        {
          label: "Cross-Client Overview",
          destination: "project_overview",
          project_id: PROJECT_B, // unauthorized project -> falls back cleanly to /client
        },
      ],
      authorizedProjectIds: new Set([PROJECT_A]),
      authorizedSubmissionIds: new Set([SUB_A1]),
    });
    expect(safeLinks).toEqual([
      { label: "View My Approved Photos", href: `/client/evidence?projectId=${PROJECT_A}` },
      { label: "View Photo", href: "/client/evidence" },
      { label: "Cross-Client Overview", href: "/client" },
    ]);

    // Feature C Assistant live invocation + conversation history
    mockInvokeCloudflareAi.mockResolvedValueOnce({
      ok: true,
      httpStatus: 200,
      errorCode: null,
      textOutput: JSON.stringify({
        answer: "One of two milestones (Inverter Mounting) is approved so far.",
        referenced_project_ids: [PROJECT_A, PROJECT_B],
        action_targets: [
          {
            label: "Browse Approved Photos",
            destination: "approved_photos",
            project_id: PROJECT_A,
          },
        ],
        missing_information_note: null,
        follow_up_questions: ["Are there any confirmed delays?"],
      }),
    });
    const aRes = await askClientProjectAssistant({
      actorId: CLIENT_USER,
      question: "Which milestones are completed?",
      projectId: PROJECT_A,
      history: [{ role: "user", text: "Hello" }],
    });
    expect(aRes.ok).toBe(true);
    if (aRes.ok) {
      expect(aRes.data.actionLinks).toEqual([
        { label: "Browse Approved Photos", href: `/client/evidence?projectId=${PROJECT_A}` },
      ]);
      expect(aRes.data.followUpQuestions).toEqual([
        "Are there any confirmed delays?",
      ]);
    }

    // Feature D Weekly Report with empty week captures hasAnyWeeklyActivity = false + fallback on timeout
    mockInvokeCloudflareAi.mockResolvedValue({
      ok: false,
      httpStatus: 504,
      errorCode: "PROVIDER_TIMEOUT",
      textOutput: null,
    });
    const wTimeout = await runClientWeeklyProjectUpdate({
      actorId: CLIENT_USER,
      projectId: PROJECT_A,
      forceRegenerate: true,
    });
    expect(wTimeout.ok).toBe(true);
    if (wTimeout.ok) {
      expect(wTimeout.data.available).toBe(false);
      expect(wTimeout.data.snapshot.hasAnyWeeklyActivity).toBe(false);
      expect(wTimeout.data.snapshot.completedThisWeekCount).toBe(0);
      expect(wTimeout.data.unavailableReason).toContain("try again");
    }

    // Rate limit enforcement
    mockCheckRateLimit.mockResolvedValueOnce({
      allowed: false,
      unavailable: false,
    });
    const rlRes = await askClientProjectAssistant({
      actorId: CLIENT_USER,
      question: "What happens next?",
    });
    expect(rlRes.ok).toBe(false);
    if (!rlRes.ok) {
      expect(rlRes.status).toBe(429);
      expect(rlRes.code).toBe("RATE_LIMITED");
    }
  });

  it("renders Client AI UI cleanly when aiEnabled=true, hides completely when aiEnabled=false, and preserves Client UI invariants", () => {
    const overview = makeSampleOverview();

    const disabledHtml = renderToStaticMarkup(
      React.createElement(ClientDashboardClient, {
        userName: "Client User",
        userEmail: "client@example.com",
        authorizedRoles: ["Client"],
        initialOverview: overview,
        aiEnabled: false,
      })
    );
    expect(disabledHtml).not.toContain("Project AI Insights");
    expect(disabledHtml).not.toContain("Explain Stage");

    const enabledHtml = renderToStaticMarkup(
      React.createElement(ClientDashboardClient, {
        userName: "Client User",
        userEmail: "client@example.com",
        authorizedRoles: ["Client"],
        initialOverview: overview,
        aiEnabled: true,
      })
    );
    expect(enabledHtml).toContain("Project AI Insights");
    expect(enabledHtml).toContain("Generate AI Summary");
    expect(enabledHtml).toContain("Explain Stage");

    const assistantHtml = renderToStaticMarkup(
      React.createElement(ClientAiHub, {
        overview,
        selectedProjectId: PROJECT_A,
        activeTab: "assistant",
        onTabChange: vi.fn(),
      })
    );
    expect(CLIENT_ASSISTANT_STARTER_QUESTIONS).toHaveLength(6);
    for (const q of CLIENT_ASSISTANT_STARTER_QUESTIONS) {
      expect(assistantHtml).toContain(q);
    }

    const weeklyHtml = renderToStaticMarkup(
      React.createElement(ClientAiHub, {
        overview,
        selectedProjectId: PROJECT_A,
        activeTab: "weekly",
        onTabChange: vi.fn(),
      })
    );
    expect(weeklyHtml).toContain("Generate Weekly Update");
    expect(weeklyHtml).toContain("Print / Save PDF");
    expect(weeklyHtml).toContain("Reporting Period");

    const milestoneCardHtml = renderToStaticMarkup(
      React.createElement(ClientMilestoneAiCard, {
        milestoneTitle: "DC String Wiring",
        loading: false,
        errorMsg: null,
        data: {
          available: true,
          cached: false,
          unavailableReason: null,
          milestone: {
            milestoneId: MILESTONE_A2,
            projectId: PROJECT_A,
            projectName: "Greenfield Solar Plant",
            siteName: "Lahore Roof North",
            title: "DC String Wiring",
            description: null,
            dueDate: "2027-01-25",
            status: "pending",
            statusLabel: "In progress",
            approvedAtDate: null,
            approvedSubmissionId: null,
            hasConfirmedDelay: false,
            delayNote: null,
          },
          aiUpdate: {
            what_milestone_involves: "DC string wiring on site.",
            current_status_explanation: "Currently in progress.",
            what_is_completed: "Pending completion.",
            what_remains: "Manager review.",
            delay_or_change_note: "No confirmed delays.",
            next_expected_step: "Await review.",
            missing_information_note: null,
          },
          generatedAt: "2027-01-02T10:00:00Z",
          dailyRemaining: 38,
          dailyLimit: 40,
        },
        onRetry: vi.fn(),
        onRefresh: vi.fn(),
        onAskAssistant: vi.fn(),
      })
    );
    expect(milestoneCardHtml).toContain("AI Milestone Update");
    expect(milestoneCardHtml).toContain("In progress (not yet approved)");

    // Ensure no client dashboard source contains banned strings or raw secrets
    const dashSource = fs.readFileSync(
      path.join(process.cwd(), "components/client/client-dashboard-client.tsx"),
      "utf8"
    );
    expect(dashSource).not.toContain("All Projects");
    expect(dashSource).not.toContain("CLOUDFLARE_API_TOKEN");
  });
});
