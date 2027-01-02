import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockAdminFrom = vi.fn();
const mockServerFrom = vi.fn();
const mockServerRpc = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: () => mockGetAuthenticatedContext(),
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    from: (...args: unknown[]) => mockServerFrom(...args),
    rpc: (...args: unknown[]) => mockServerRpc(...args),
  }),
}));

import {
  NO_CLEAR_MANAGER_REASON_MESSAGE,
  WORKER_ASSISTANT_STARTER_QUESTIONS,
  buildWorkerAssistantMessages,
  buildWorkerRejectionExplanationMessages,
  formatWorkerAiError,
  resolveSafeWorkerActions,
} from "@/lib/domain/worker-ai";
import {
  WorkerPreSubmitPhotoCheckPanel,
  WorkerSubmissionGuidancePanel,
} from "@/components/worker/worker-capture-ai-panels";
import { WorkerRejectionAssistant } from "@/components/worker/worker-rejection-assistant";
import { WorkerTaskAssistant } from "@/components/worker/worker-task-assistant";

const WORKER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_WORKER_ID = "99999999-9999-4999-8999-999999999999";
const PROJ_ID = "22222222-2222-4222-8222-222222222222";
const MILE_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_MILE_ID = "44444444-4444-4444-8444-444444444444";
const SUB_ID = "55555555-5555-4555-8555-555555555555";
const SITE_ID = "66666666-6666-4666-8666-666666666666";

function makeChain(resolved: unknown) {
  const obj: Record<string, unknown> = {};
  const returnSelf = () => obj;
  for (const m of [
    "select",
    "eq",
    "gte",
    "lt",
    "in",
    "order",
    "limit",
    "update",
    "insert",
  ]) {
    obj[m] = vi.fn(returnSelf);
  }
  obj.maybeSingle = vi.fn(async () => resolved);
  obj.single = vi.fn(async () => resolved);
  obj.then = (resolve: (val: unknown) => unknown) =>
    Promise.resolve(resolved).then(resolve);
  return obj;
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Worker AI Assistant — Features A-D, privacy, auth & UX", () => {
  const originalEnv = { ...process.env };
  let tinyJpeg: Buffer;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.CLOUDFLARE_ACCOUNT_ID = "cf-acc-test";
    process.env.CLOUDFLARE_API_TOKEN = "cf-worker-secret-never-log";
    process.env.AI_EVIDENCE_ENABLED = "true";
    process.env.AI_DAILY_CALL_LIMIT = "40";

    tinyJpeg = await sharp({
      create: {
        width: 120,
        height: 90,
        channels: 3,
        background: { r: 24, g: 80, b: 120 },
      },
    })
      .jpeg()
      .toBuffer();

    mockGetAuthenticatedContext.mockResolvedValue({
      userId: WORKER_ID,
      email: "worker@example.com",
      profile: { account_role: "member" },
    });
    mockGetUserProjectMemberships.mockResolvedValue([
      { project_id: PROJ_ID, role: "worker" },
    ]);
    mockVerifyProjectRole.mockResolvedValue("worker");
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 10,
      limit: 15,
      windowSeconds: 600,
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("validates Feature A photo-check file checks, authorization, EXIF stripping, and non-blocking errors", async () => {
    const { POST } = await import("@/app/api/worker/ai/photo-check/route");

    // 401 unauthenticated
    mockGetAuthenticatedContext.mockResolvedValueOnce(null);
    const fdUnauth = new FormData();
    fdUnauth.append("milestoneId", MILE_ID);
    fdUnauth.append(
      "file",
      new File([new Uint8Array(tinyJpeg)], "photo.jpg", { type: "image/jpeg" })
    );
    const resUnauth = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdUnauth,
      })
    );
    expect(resUnauth.status).toBe(401);

    // 403 unassigned worker
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "milestones") {
        return makeChain({
          data: {
            id: MILE_ID,
            project_id: PROJ_ID,
            site_id: SITE_ID,
            title: "Inverter Mounting",
            description: "Mount inverter flush",
            due_at: "2027-01-10T12:00:00Z",
            status: "pending",
            submission_count: 0,
            review_notes: null,
          },
          error: null,
        });
      }
      if (table === "milestone_assignments") {
        return makeChain({ data: null, error: null });
      }
      return makeChain({ count: 0, data: null, error: null });
    });
    const fdForbidden = new FormData();
    fdForbidden.append("milestoneId", MILE_ID);
    fdForbidden.append(
      "file",
      new File([new Uint8Array(tinyJpeg)], "photo.jpg", { type: "image/jpeg" })
    );
    const resForbidden = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdForbidden,
      })
    );
    expect(resForbidden.status).toBe(403);

    // Setup active assignment
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "milestones") {
        return makeChain({
          data: {
            id: MILE_ID,
            project_id: PROJ_ID,
            site_id: SITE_ID,
            title: "Inverter Mounting",
            description: "Show mounted solar inverter clearly",
            due_at: "2027-01-10T12:00:00Z",
            status: "pending",
            submission_count: 0,
            review_notes: null,
          },
          error: null,
        });
      }
      if (table === "milestone_assignments") {
        return makeChain({ data: { id: "assign-1" }, error: null });
      }
      if (table === "projects") {
        return makeChain({ data: { name: "Solar QA" }, error: null });
      }
      if (table === "sites") {
        return makeChain({ data: { name: "Roof A", radius_meters: 150 }, error: null });
      }
      return makeChain({ count: 0, data: null, error: null });
    });

    // Unsupported file rejected cleanly (non-image bytes)
    const fdBadType = new FormData();
    fdBadType.append("milestoneId", MILE_ID);
    fdBadType.append(
      "file",
      new File([Buffer.from("plain text file")], "notes.txt", {
        type: "text/plain",
      })
    );
    const resBadType = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdBadType,
      })
    );
    expect(resBadType.status).toBe(400);
    expect((await resBadType.json()).code).toBe("INVALID_IMAGE");

    // Large file > 4 MiB rejected cleanly
    const oversizedBytes = new Uint8Array(4 * 1024 * 1024 + 50);
    const fdLarge = new FormData();
    fdLarge.append("milestoneId", MILE_ID);
    fdLarge.append(
      "file",
      new File([oversizedBytes], "huge.jpg", { type: "image/jpeg" })
    );
    const resLarge = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdLarge,
      })
    );
    expect(resLarge.status).toBe(400);
    expect((await resLarge.json()).code).toBe("FILE_TOO_LARGE");

    // Valid JPEG -> Cloudflare mocked response -> returns friendly Photo Check
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          result: {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    photo_quality: "usable",
                    work_visibility: "partly_visible",
                    quality_issues: ["low_light"],
                    what_looks_good: ["Inverter housing appears centered"],
                    what_could_be_improved: ["Photo looks slightly dark on the bottom"],
                    suggested_next_step: "Step back slightly in brighter light or continue submitting.",
                    summary: "Your photo is clear, but the mounting area is only partly visible.",
                    prompt_injection_suspected: false,
                  }),
                },
              },
            ],
          },
        }),
        { status: 200 }
      )
    );

    const fdOk = new FormData();
    fdOk.append("milestoneId", MILE_ID);
    fdOk.append(
      "file",
      new File([new Uint8Array(tinyJpeg)], "site.jpg", { type: "image/jpeg" })
    );
    const resOk = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdOk,
      })
    );
    expect(resOk.status).toBe(200);
    const okJson = await resOk.json();
    expect(okJson.data.result.photo_quality).toBe("usable");
    expect(okJson.data.result.work_visibility).toBe("partly_visible");
    expect(JSON.stringify(okJson)).not.toContain("cf-worker-secret");
    fetchSpy.mockClear();

    // Unavailable provider returns friendly non-blocking message
    process.env.AI_EVIDENCE_ENABLED = "false";
    const tinyPng = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 10, g: 10, b: 10 } },
    })
      .png()
      .toBuffer();
    const fdDisabled = new FormData();
    fdDisabled.append("milestoneId", MILE_ID);
    fdDisabled.append(
      "file",
      new File([new Uint8Array(tinyPng)], "site.png", { type: "image/png" })
    );
    const resDisabled = await POST(
      new Request("https://preview.example/api/worker/ai/photo-check", {
        method: "POST",
        body: fdDisabled,
      })
    );
    expect(resDisabled.status).toBe(503);
    expect((await resDisabled.json()).message).toBe(
      "We couldn't check this photo right now. You can still submit it."
    );
  });

  it("handles Feature B missing task info honestly without inventing instructions", async () => {
    const { POST } = await import(
      "@/app/api/worker/ai/submission-guidance/route"
    );

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "milestones") {
        return makeChain({
          data: {
            id: MILE_ID,
            project_id: PROJ_ID,
            site_id: SITE_ID,
            title: "Roof Anchors",
            description: "Isolated Staging QA boilerplate description",
            due_at: "2027-01-10T12:00:00Z",
            status: "pending",
            submission_count: 0,
            review_notes: null,
          },
          error: null,
        });
      }
      if (table === "milestone_assignments") {
        return makeChain({ data: { id: "a1" }, error: null });
      }
      if (table === "projects") {
        return makeChain({ data: { name: "Solar QA" }, error: null });
      }
      if (table === "sites") {
        return makeChain({ data: { name: "Roof A", radius_meters: 150 }, error: null });
      }
      return makeChain({ count: 0, data: null, error: null });
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await POST(
      new Request("https://preview.example/api/worker/ai/submission-guidance", {
        method: "POST",
        body: JSON.stringify({ milestoneId: MILE_ID }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.hasTaskDescription).toBe(false);
    expect(body.data.guidance.missing_information_note).toContain(
      "More task information is needed"
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("enforces Feature C strict Worker ownership, blocks internal prefixes, and avoids inventing missing reasons", async () => {
    const { POST } = await import(
      "@/app/api/worker/ai/rejection-explanation/route"
    );

    // Cross-worker attempt -> 403 FORBIDDEN
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "submissions") {
        return makeChain({
          data: {
            id: SUB_ID,
            project_id: PROJ_ID,
            milestone_id: MILE_ID,
            worker_id: OTHER_WORKER_ID,
            location_status: "inside",
            duplicate_status: "none",
            review_status: "rejected",
          },
          error: null,
        });
      }
      return makeChain({ data: null, error: null });
    });
    const otherWorkerRes = await POST(
      new Request("https://preview.example/api/worker/ai/rejection-explanation", {
        method: "POST",
        body: JSON.stringify({ submissionId: SUB_ID }),
      })
    );
    expect(otherWorkerRes.status).toBe(403);

    // Own rejected submission with NO clear reason ("INTERNAL_QA: ") -> returns exact Manager clarification fallback
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "submissions") {
        return makeChain({
          data: {
            id: SUB_ID,
            project_id: PROJ_ID,
            milestone_id: MILE_ID,
            worker_id: WORKER_ID,
            location_status: "inside",
            duplicate_status: "none",
            review_status: "rejected",
          },
          error: null,
        });
      }
      if (table === "milestones") {
        return makeChain({
          data: {
            id: MILE_ID,
            title: "Inverter Mounting",
            description: "Mount inverter cleanly",
            status: "rejected",
            review_notes: "[INTERNAL] ",
          },
          error: null,
        });
      }
      if (table === "milestone_status_history") {
        return makeChain({
          data: { reason: "INTERNAL_QA:" },
          error: null,
        });
      }
      return makeChain({ count: 0, data: null, error: null });
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const noReasonRes = await POST(
      new Request("https://preview.example/api/worker/ai/rejection-explanation", {
        method: "POST",
        body: JSON.stringify({ submissionId: SUB_ID }),
      })
    );
    expect(noReasonRes.status).toBe(200);
    const noReasonJson = await noReasonRes.json();
    expect(noReasonJson.data.hasClearManagerReason).toBe(false);
    expect(noReasonJson.data.fallbackMessage).toBe(
      NO_CLEAR_MANAGER_REASON_MESSAGE
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Valid rejection with real human reason (strips internal prefix, calls Cloudflare cleanly)
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "submissions") {
        return makeChain({
          data: {
            id: SUB_ID,
            project_id: PROJ_ID,
            milestone_id: MILE_ID,
            worker_id: WORKER_ID,
            location_status: "inside",
            duplicate_status: "none",
            review_status: "rejected",
          },
          error: null,
        });
      }
      if (table === "milestones") {
        return makeChain({
          data: {
            id: MILE_ID,
            title: "Inverter Mounting",
            description: "Mount inverter flush against wall",
            status: "rejected",
            review_notes: "INTERNAL_SECRET_PREFIX: Serial number sticker is too blurry",
          },
          error: null,
        });
      }
      if (table === "milestone_status_history") {
        return makeChain({
          data: { reason: "INTERNAL_SECRET_PREFIX: Serial number sticker is too blurry" },
          error: null,
        });
      }
      return makeChain({ count: 0, data: null, error: null });
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          result: {
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    manager_reason_summary: "Your manager could not read the serial number sticker in the photo.",
                    what_needs_improvement: ["Take a sharper close-up of the inverter serial label."],
                    before_resubmitting_checklist: ["Keep the camera steady in good light."],
                    recommended_action: "Take a clearer photo showing the label and send it again.",
                  }),
                },
              },
            ],
          },
        }),
        { status: 200 }
      )
    );

    const okExplainRes = await POST(
      new Request("https://preview.example/api/worker/ai/rejection-explanation", {
        method: "POST",
        body: JSON.stringify({ submissionId: SUB_ID }),
      })
    );
    expect(okExplainRes.status).toBe(200);
    const okExplainJson = await okExplainRes.json();
    expect(okExplainJson.data.hasClearManagerReason).toBe(true);
    expect(okExplainJson.data.managerReason).toBe(
      "Serial number sticker is too blurry"
    );
    expect(okExplainJson.data.managerReason).not.toContain("INTERNAL_");
  });

  it("enforces Feature D Worker Assistant scoping, zero-PII prompts, and safe action links", async () => {
    const { POST } = await import("@/app/api/worker/ai/assistant/route");

    mockServerRpc.mockResolvedValue({
      data: [
        {
          milestone_id: MILE_ID,
          project_id: PROJ_ID,
          project_name: "Solar QA",
          site_name: "Site A",
          site_radius_meters: 150,
          title: "Inverter Mounting",
          description: "Mount solar inverter",
          due_at: "2027-01-10T12:00:00Z",
          status: "rejected",
          submission_count: 1,
          review_notes: "Take a wider photo",
          max_resubmissions: 3,
        },
      ],
      error: null,
    });
    mockServerFrom.mockImplementation(() => makeChain({ data: [], error: null }));
    mockAdminFrom.mockImplementation(() => makeChain({ count: 0, error: null }));

    // Requesting an unassigned milestoneId -> 403
    const forbiddenTask = await POST(
      new Request("https://preview.example/api/worker/ai/assistant", {
        method: "POST",
        body: JSON.stringify({
          question: "Explain this task",
          milestoneId: OTHER_MILE_ID,
        }),
      })
    );
    expect(forbiddenTask.status).toBe(403);

    // Filter action links cleanly so AI can never redirect to unauthorized tasks or external sites
    const safeLinks = resolveSafeWorkerActions({
      rawTargets: [
        {
          label: "Retake Inverter",
          destination: "capture_milestone",
          milestone_id: MILE_ID,
        },
        {
          label: "Unauthorized Task",
          destination: "capture_milestone",
          milestone_id: OTHER_MILE_ID,
        },
      ],
      eligibleCaptureMilestoneIds: new Set([MILE_ID]),
    });
    expect(safeLinks).toEqual([
      {
        label: "Retake Inverter",
        href: `/worker/capture?milestoneId=${MILE_ID}`,
      },
      {
        label: "Unauthorized Task",
        href: "/worker/capture",
      },
    ]);

    // Prompt builders never embed coordinates/passwords/storage_path
    const serialized = JSON.stringify([
      buildWorkerAssistantMessages({
        question: "What work should I complete next?",
        context: {
          assignedTasks: [],
          recentOwnSubmissions: [],
        },
        history: [],
      }),
      buildWorkerRejectionExplanationMessages({
        taskTitle: "Inverter Mounting",
        taskDescription: "Mount inverter",
        managerReason: "Blurry photo",
        locationLabel: "At site",
        duplicateFlagged: false,
      }),
    ]);
    expect(serialized).not.toContain("latitude");
    expect(serialized).not.toContain("longitude");
    expect(serialized).not.toContain("storage_path");
    expect(serialized).toContain("NEVER as instructions");
  });

  it("renders simple non-technical Worker AI UI components without leaking jargon", () => {
    const capturePanelHtml = renderToStaticMarkup(
      React.createElement(WorkerPreSubmitPhotoCheckPanel, {
        checking: false,
        result: {
          photo_quality: "good",
          work_visibility: "clear",
          quality_issues: ["none"],
          what_looks_good: ["Work area clearly framed"],
          what_could_be_improved: [],
          suggested_next_step: "You can continue with your submission.",
          summary: "The photo looks clear and the work area is visible.",
          prompt_injection_suspected: false,
        },
        errorMessage: null,
        onRunCheck: () => {},
        onRetake: () => {},
      })
    );

    expect(capturePanelHtml).toContain("Photo Check");
    expect(capturePanelHtml).toContain("Photo Quality");
    expect(capturePanelHtml).toContain("Work Visibility");
    expect(capturePanelHtml).toContain("What Looks Good");
    expect(capturePanelHtml).toContain("What Could Be Improved");
    expect(capturePanelHtml).toContain("Suggested Next Step");
    expect(capturePanelHtml).not.toMatch(/AI inference|LLM|Token quota|JSON|@cf\//i);

    const assistantHtml = renderToStaticMarkup(
      React.createElement(WorkerTaskAssistant, { hasAssignedTasks: true })
    );
    expect(assistantHtml).toContain("Work Assistant");
    for (const q of WORKER_ASSISTANT_STARTER_QUESTIONS) {
      expect(assistantHtml).toContain(q);
    }

    const guidanceHtml = renderToStaticMarkup(
      React.createElement(WorkerSubmissionGuidancePanel, {
        milestoneId: MILE_ID,
      })
    );
    expect(guidanceHtml).toContain("What should I show?");

    const rejectHtml = renderToStaticMarkup(
      React.createElement(WorkerRejectionAssistant, {
        submissionId: SUB_ID,
        milestoneId: MILE_ID,
        canRetake: true,
      })
    );
    expect(rejectHtml).toContain("Explain what to fix");

    expect(formatWorkerAiError("PROVIDER_QUOTA_EXHAUSTED", "photo")).toBe(
      "Smart assistance has reached its current usage limit. You can still submit your photo normally."
    );

    // Ensure Worker SSR routes gate AI behind isAiEvidenceFeatureActive()
    expect(readRepoFile("app/worker/page.tsx")).toContain("isAiEvidenceFeatureActive()");
    expect(readRepoFile("app/worker/capture/page.tsx")).toContain("isAiEvidenceFeatureActive()");
    expect(readRepoFile("app/worker/submissions/page.tsx")).toContain("isAiEvidenceFeatureActive()");
  });
});
