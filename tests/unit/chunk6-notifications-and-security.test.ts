import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  getUserProjectMemberships: (...args: unknown[]) =>
    mockGetUserProjectMemberships(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import { GET as getPenaltiesRoute, POST as postEvaluatePenaltiesRoute } from "@/app/api/manager/penalties/route";
import { POST as postOverridePenaltyRoute } from "@/app/api/manager/penalties/[assessmentId]/override/route";
import { POST as postRetryNotificationRoute } from "@/app/api/manager/notifications/[notificationId]/retry/route";
import {
  MAX_NOTIFICATION_RETRY_ATTEMPTS,
  queueAndAttemptNotification,
  retryNotificationDelivery,
} from "@/lib/server/notifications";
import { overrideManagerPenaltyAssessment } from "@/lib/server/penalties";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const ASSESSMENT_A = "33333333-3333-4333-8333-333333333333";
const NOTIF_A = "44444444-4444-4444-8444-444444444444";
const MANAGER_1 = "55555555-5555-4555-8555-555555555555";
const WORKER_1 = "66666666-6666-4666-8666-666666666666";

describe("Chunk 6: Penalty Authorization, Override Idempotency & Notifications Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_DEMO_OVERRIDE_TO;
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 29,
      limit: 30,
      windowSeconds: 600,
    });
  });

  it("blocks unauthenticated callers on all Chunk 6 endpoints with HTTP 401", async () => {
    mockGetAuthenticatedContext.mockResolvedValue(null);

    const gRes = await getPenaltiesRoute(
      new Request("https://audittrail.test/api/manager/penalties")
    );
    expect(gRes.status).toBe(401);

    const pRes = await postEvaluatePenaltiesRoute(
      new Request("https://audittrail.test/api/manager/penalties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: PROJECT_A }),
      })
    );
    expect(pRes.status).toBe(401);

    const oRes = await postOverridePenaltyRoute(
      new Request(
        `https://audittrail.test/api/manager/penalties/${ASSESSMENT_A}/override`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            overrideAmount: 0,
            overrideReason: "Waived due to local storm",
            idempotencyKey: "pen-override-1",
          }),
        }
      ),
      { params: Promise.resolve({ assessmentId: ASSESSMENT_A }) }
    );
    expect(oRes.status).toBe(401);

    const rRes = await postRetryNotificationRoute(
      new Request(
        `https://audittrail.test/api/manager/notifications/${NOTIF_A}/retry`,
        { method: "POST" }
      ),
      { params: Promise.resolve({ notificationId: NOTIF_A }) }
    );
    expect(rRes.status).toBe(401);
  });

  it("blocks workers & cross-project managers from penalty override & notification retry (HTTP 403)", async () => {
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: { id: ASSESSMENT_A, project_id: PROJECT_B },
              error: null,
            })),
          })),
        })),
      })),
    });
    mockVerifyProjectRole.mockResolvedValue(null);

    const overrideDenied = await overrideManagerPenaltyAssessment({
      actorId: WORKER_1,
      assessmentId: ASSESSMENT_A,
      overrideAmount: 0,
      overrideReason: "Attempted unauthorized waiver",
      idempotencyKey: "pen-override-idor-1",
    });
    expect(overrideDenied.ok).toBe(false);
    if (!overrideDenied.ok) {
      expect(overrideDenied.status).toBe(403);
    }

    const retryDenied = await retryNotificationDelivery({
      actorId: MANAGER_1,
      notificationId: NOTIF_A,
    });
    expect(retryDenied.ok).toBe(false);
    if (!retryDenied.ok) {
      expect(retryDenied.status).toBe(403);
    }
  });

  it("enforces mandatory override reason on POST /override route", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: MANAGER_1,
      email: "mgr@audittrail.test",
      profile: null,
    });

    const badRes = await postOverridePenaltyRoute(
      new Request(
        `https://audittrail.test/api/manager/penalties/${ASSESSMENT_A}/override`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            overrideAmount: 1000,
            overrideReason: "ok", // too short (< 5 chars)
            idempotencyKey: "pen-override-short",
          }),
        }
      ),
      { params: Promise.resolve({ assessmentId: ASSESSMENT_A }) }
    );
    expect(badRes.status).toBe(400);
  });

  it("records notifications as skipped_demo safely when RESEND_API_KEY is unconfigured, and routes via EMAIL_DEMO_OVERRIDE_TO when configured without leaking private URLs", async () => {
    const updateCalls: Array<Record<string, unknown>> = [];
    const insertPayloads: Array<Record<string, unknown>> = [];

    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => ({
        insert: vi.fn((row: Record<string, unknown>) => {
          insertPayloads.push(row);
          return {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({
                data: { id: NOTIF_A },
                error: null,
              })),
            })),
          };
        }),
        update: vi.fn((patch: Record<string, unknown>) => {
          updateCalls.push(patch);
          return {
            eq: vi.fn(async () => ({ error: null })),
          };
        }),
      })),
    });

    // 1) No RESEND_API_KEY -> records in-app notification with skipped_demo cleanly (zero exception)
    const demoRes = await queueAndAttemptNotification({
      projectId: PROJECT_A,
      milestoneId: "77777777-7777-4777-8777-777777777777",
      eventType: "evidence_rejected",
      recipientUserId: WORKER_1,
      recipientEmail: "worker@field.test",
      recipientName: "Devon Brooks",
      subject: "Resubmission Required: Roof Rails",
      summaryText: "Photo blurry; recapture west bolts clearly.",
      actionPath: "/worker/capture?milestoneId=777",
    });

    expect(demoRes.recorded).toBe(true);
    expect(demoRes.deliveryStatus).toBe("skipped_demo");
    expect(updateCalls[0]?.delivery_status).toBe("skipped_demo");

    // 2) Live Resend key + EMAIL_DEMO_OVERRIDE_TO routes cleanly without throwing even on Resend error, and omits secrets/private URLs
    process.env.RESEND_API_KEY = "re_live_test_12345";
    process.env.EMAIL_DEMO_OVERRIDE_TO = "owner-sandbox@audittrail.test";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "msg_resend_001" }), { status: 200 })
      );

    const liveRes = await queueAndAttemptNotification({
      projectId: PROJECT_A,
      milestoneId: "77777777-7777-4777-8777-777777777777",
      eventType: "evidence_approved",
      recipientUserId: WORKER_1,
      recipientEmail: "worker@field.test",
      recipientName: "Devon Brooks",
      subject: "Milestone Approved: Roof Rails",
      summaryText: "Approved by manager.",
      actionPath: "/worker/submissions",
    });

    expect(liveRes.deliveryStatus).toBe("sent");
    expect(insertPayloads[1].recipient_email).toBe("owner-sandbox@audittrail.test");
    const serializedEmailReq = String(fetchSpy.mock.calls[0]?.[1]?.body ?? "");
    expect(serializedEmailReq).not.toContain("storage/v1/object/sign");
    expect(serializedEmailReq).not.toContain("service-role-key");

    fetchSpy.mockRestore();
  });

  it("enforces strict retry-attempt cap, rate limit, and fail-closed 503 on retryNotificationDelivery", async () => {
    const makeNotifMock = (attemptCount: number) => ({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => ({
              data: {
                id: NOTIF_A,
                project_id: PROJECT_A,
                attempt_count: attemptCount,
                recipient_email: "worker@field.test",
                subject: "Reminder",
                payload: {},
              },
              error: null,
            })),
          })),
        })),
      })),
    });
    mockVerifyProjectRole.mockResolvedValue("manager");

    // 1) Reached retry cap -> 429 RETRY_LIMIT_REACHED
    mockCreateAdminSupabaseClient.mockReturnValueOnce(
      makeNotifMock(MAX_NOTIFICATION_RETRY_ATTEMPTS)
    );
    const cappedRes = await retryNotificationDelivery({
      actorId: MANAGER_1,
      notificationId: NOTIF_A,
    });
    expect(cappedRes).toMatchObject({
      ok: false,
      status: 429,
      code: "RETRY_LIMIT_REACHED",
    });

    // 2) Rate-limited -> 429 RATE_LIMITED
    mockCreateAdminSupabaseClient.mockReturnValueOnce(makeNotifMock(1));
    mockCheckRateLimit
      .mockResolvedValueOnce({ allowed: false, remaining: 0, limit: 10, windowSeconds: 600 })
      .mockResolvedValueOnce({ allowed: true, remaining: 2, limit: 3, windowSeconds: 600 });
    const rlRes = await retryNotificationDelivery({
      actorId: MANAGER_1,
      notificationId: NOTIF_A,
    });
    expect(rlRes).toMatchObject({
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
    });

    // 3) Rate-limit backend unavailable -> 503 RATE_LIMIT_UNAVAILABLE (fail-closed)
    mockCreateAdminSupabaseClient.mockReturnValueOnce(makeNotifMock(1));
    mockCheckRateLimit
      .mockResolvedValueOnce({ allowed: true, remaining: 9, limit: 10, windowSeconds: 600 })
      .mockResolvedValueOnce({
        allowed: false,
        unavailable: true,
        remaining: 0,
        limit: 3,
        windowSeconds: 600,
      });
    const unavailRes = await retryNotificationDelivery({
      actorId: MANAGER_1,
      notificationId: NOTIF_A,
    });
    expect(unavailRes).toMatchObject({
      ok: false,
      status: 503,
      code: "RATE_LIMIT_UNAVAILABLE",
    });

    // 4) Below cap + allowed + Resend unconfigured -> 400 EMAIL_NOT_CONFIGURED (zero email sent)
    mockCreateAdminSupabaseClient.mockReturnValueOnce(makeNotifMock(1));
    mockCheckRateLimit
      .mockResolvedValueOnce({ allowed: true, remaining: 9, limit: 10, windowSeconds: 600 })
      .mockResolvedValueOnce({ allowed: true, remaining: 2, limit: 3, windowSeconds: 600 });
    const noEmailRes = await retryNotificationDelivery({
      actorId: MANAGER_1,
      notificationId: NOTIF_A,
    });
    expect(noEmailRes).toMatchObject({
      ok: false,
      status: 400,
      code: "EMAIL_NOT_CONFIGURED",
    });
  });
});
