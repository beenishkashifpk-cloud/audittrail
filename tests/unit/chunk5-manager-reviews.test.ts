import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// Hoisted mock handles for auth, rate-limit, server Supabase, and admin Supabase
const mockGetAuthenticatedContext = vi.fn();
const mockGetUserProjectMemberships = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();
const mockCreateAdminSupabaseClient = vi.fn();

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

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

import {
  buildDecisionRequestHashPayload,
  canManagerDecideSubmission,
  describeDuplicateEvidenceNotice,
  formatSubmissionCode,
} from "@/lib/domain/reviews";
import {
  reviewQueueFilterSchema,
  submissionDecisionSchema,
} from "@/lib/domain/schemas";
import {
  getManagerReviewQueue,
  getManagerSubmissionDetail,
  SIGNED_EVIDENCE_URL_TTL_SECONDS,
  submitManagerReviewDecision,
} from "@/lib/server/reviews";
import { GET as getQueueRoute } from "@/app/api/manager/reviews/route";
import { GET as getDetailRoute } from "@/app/api/manager/reviews/[submissionId]/route";
import { POST as postDecisionRoute } from "@/app/api/manager/reviews/[submissionId]/decision/route";

const PROJECT_A = "11111111-1111-4111-8111-111111111111";
const PROJECT_B = "22222222-2222-4222-8222-222222222222";
const SITE_A = "33333333-3333-4333-8333-333333333333";
const MILESTONE_A = "44444444-4444-4444-8444-444444444444";
const SUBMISSION_A = "55555555-5555-4555-8555-555555555555";
const MATCHED_SUB_B = "66666666-6666-4666-8666-666666666666";
const MANAGER_1 = "77777777-7777-4777-8777-777777777777";
const MANAGER_2 = "88888888-8888-4888-8888-888888888888";
const WORKER_1 = "99999999-9999-4999-8999-999999999999";

/**
 * Chainable query builder stub that resolves to { data, error: null } for
 * `.maybeSingle()`, `.single()`, or awaiting directly.
 */
function makeQueryBuilder(result: { data: unknown; error?: unknown }) {
  const payload = { data: result.data, error: result.error ?? null };
  const builder: Record<string, unknown> = {};
  const chainMethods = [
    "select",
    "eq",
    "in",
    "order",
    "limit",
    "gte",
    "lte",
    "neq",
  ];
  for (const method of chainMethods) {
    builder[method] = vi.fn(() => builder);
  }
  builder.maybeSingle = vi.fn(async () => payload);
  builder.single = vi.fn(async () => payload);
  builder.then = (
    onFulfilled: (v: unknown) => unknown,
    onRejected?: (e: unknown) => unknown
  ) => Promise.resolve(payload).then(onFulfilled, onRejected);
  return builder;
}

describe("Chunk 5: Manager Review Domain Rules & Schemas", () => {
  it("enforces mandatory rejection reason (>= 3 chars) and strips unknown fields", () => {
    const missingReason = submissionDecisionSchema.safeParse({
      decision: "rejected",
      reason: "  ",
      idempotencyKey: "rev-12345678",
    });
    expect(missingReason.success).toBe(false);

    const shortReason = submissionDecisionSchema.safeParse({
      decision: "rejected",
      reason: "no",
      idempotencyKey: "rev-12345678",
    });
    expect(shortReason.success).toBe(false);

    const validReject = submissionDecisionSchema.safeParse({
      decision: "rejected",
      reason: "Photo is blurry; retake mounting bracket clearly.",
      idempotencyKey: "rev-12345678",
      role: "admin", // mass-assignment attempt
      projectId: PROJECT_B, // untrusted client projectId
    });
    expect(validReject.success).toBe(true);
    if (validReject.success) {
      expect("role" in validReject.data).toBe(false);
      expect("projectId" in validReject.data).toBe(false);
    }

    const validApprove = submissionDecisionSchema.safeParse({
      decision: "approved",
      reason: "",
      idempotencyKey: "rev-87654321",
    });
    expect(validApprove.success).toBe(true);
  });

  it("enforces self-approval policy and non-pending submission lock rules", () => {
    const selfBlocked = canManagerDecideSubmission({
      milestoneStatus: "submitted",
      submissionReviewStatus: "pending_review",
      actorId: MANAGER_1,
      workerId: MANAGER_1,
      allowManagerSelfApproval: false,
    });
    expect(selfBlocked.canDecide).toBe(false);
    expect(selfBlocked.selfApprovalBlocked).toBe(true);

    const selfAllowedWhenConfigured = canManagerDecideSubmission({
      milestoneStatus: "submitted",
      submissionReviewStatus: "pending_review",
      actorId: MANAGER_1,
      workerId: MANAGER_1,
      allowManagerSelfApproval: true,
    });
    expect(selfAllowedWhenConfigured.canDecide).toBe(true);
    expect(selfAllowedWhenConfigured.selfApprovalBlocked).toBe(false);

    const supersededAttempt = canManagerDecideSubmission({
      milestoneStatus: "submitted",
      submissionReviewStatus: "superseded",
      actorId: MANAGER_1,
      workerId: WORKER_1,
      allowManagerSelfApproval: false,
    });
    expect(supersededAttempt.canDecide).toBe(false);

    const alreadyApproved = canManagerDecideSubmission({
      milestoneStatus: "approved",
      submissionReviewStatus: "approved",
      actorId: MANAGER_1,
      workerId: WORKER_1,
      allowManagerSelfApproval: false,
    });
    expect(alreadyApproved.canDecide).toBe(false);
  });

  it("never labels perceptual visual similarity automatically as fraud", () => {
    const notice = describeDuplicateEvidenceNotice({
      duplicateStatus: "similar_match",
      hammingDistance: 6,
      configuredThreshold: 10,
    });
    expect(notice.tone).toBe("warning");
    expect(notice.headline).toMatch(/91% visual match/i);
    expect(notice.body).toMatch(/not an automatic fraud determination/i);
    expect(notice.body).toMatch(/human Manager review/i);

    const unconfirmed = describeDuplicateEvidenceNotice({
      duplicateStatus: "none",
      hammingDistance: null,
      configuredThreshold: null,
    });
    expect(unconfirmed.tone).toBe("verified");
    expect(unconfirmed.body).toMatch(/threshold is confirmed/i);
  });

  it("validates queue filters and formats deterministic submission codes & request hashes", () => {
    expect(formatSubmissionCode(SUBMISSION_A)).toBe("EV-555555");
    expect(
      reviewQueueFilterSchema.safeParse({
        projectId: PROJECT_A,
        reviewStatus: "pending_review",
      }).success
    ).toBe(true);
    expect(
      reviewQueueFilterSchema.safeParse({ projectId: "not-a-uuid" }).success
    ).toBe(false);

    const hashA = buildDecisionRequestHashPayload({
      submissionId: SUBMISSION_A,
      milestoneId: MILESTONE_A,
      decision: "rejected",
      reason: "  Retake photo  ",
    });
    const hashB = buildDecisionRequestHashPayload({
      submissionId: SUBMISSION_A,
      milestoneId: MILESTONE_A,
      decision: "rejected",
      reason: "Retake photo",
    });
    expect(hashA).toBe(hashB);
  });
});

describe("Chunk 5: Authorization, IDOR, Signed URL & Concurrency Semantics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 59,
      limit: 60,
      windowSeconds: 600,
    });
  });

  it("blocks unauthenticated requests across all Manager review routes with HTTP 401", async () => {
    mockGetAuthenticatedContext.mockResolvedValue(null);

    const qRes = await getQueueRoute(
      new Request("https://audittrail.test/api/manager/reviews")
    );
    expect(qRes.status).toBe(401);

    const dRes = await getDetailRoute(
      new Request(`https://audittrail.test/api/manager/reviews/${SUBMISSION_A}`),
      { params: Promise.resolve({ submissionId: SUBMISSION_A }) }
    );
    expect(dRes.status).toBe(401);

    const pRes = await postDecisionRoute(
      new Request(
        `https://audittrail.test/api/manager/reviews/${SUBMISSION_A}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: "approved",
            idempotencyKey: "rev-12345678",
          }),
        }
      ),
      { params: Promise.resolve({ submissionId: SUBMISSION_A }) }
    );
    expect(pRes.status).toBe(401);
  });

  it("blocks non-manager accounts and cross-project IDOR queue requests with HTTP 403", async () => {
    // Worker-only user attempting to read review queue
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "worker" },
    ]);
    const workerQueueRes = await getManagerReviewQueue(WORKER_1);
    expect(workerQueueRes.ok).toBe(false);
    if (!workerQueueRes.ok) {
      expect(workerQueueRes.status).toBe(403);
    }

    // Manager of Project A attempting to query Project B's queue (IDOR)
    mockGetUserProjectMemberships.mockResolvedValueOnce([
      { project_id: PROJECT_A, role: "manager" },
    ]);
    const idorQueueRes = await getManagerReviewQueue(MANAGER_1, {
      projectId: PROJECT_B,
    });
    expect(idorQueueRes.ok).toBe(false);
    if (!idorQueueRes.ok) {
      expect(idorQueueRes.status).toBe(403);
      expect(idorQueueRes.code).toBe("FORBIDDEN_PROJECT");
    }
  });

  it("NEVER mints a signed Storage URL when caller is not an authorized manager of the submission's project", async () => {
    const createSignedUrl = vi.fn();
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: SUBMISSION_A,
            project_id: PROJECT_B,
            milestone_id: MILESTONE_A,
            storage_path: `${PROJECT_B}/${MILESTONE_A}/secret.jpg`,
            duplicate_match_submission_id: null,
          },
        })
      ),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    });

    // Caller (e.g., Worker or Manager of Project A) is NOT a manager of PROJECT_B
    mockVerifyProjectRole.mockResolvedValueOnce(null);

    const res = await getManagerSubmissionDetail(MANAGER_1, SUBMISSION_A);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(403);
    }
    // Critical security invariant: Storage signing MUST NOT be called on unauthorized access!
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it("mints short-lived signed URL for authorized manager, strips storage_path, and redacts cross-project duplicate matches", async () => {
    const createSignedUrl = vi.fn(async () => ({
      data: { signedUrl: "https://storage.example/signed-token?exp=120" },
      error: null,
    }));

    let adminSubmissionCalls = 0;
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "submissions") {
          adminSubmissionCalls += 1;
          if (adminSubmissionCalls === 1) {
            return makeQueryBuilder({
              data: {
                id: SUBMISSION_A,
                project_id: PROJECT_A,
                milestone_id: MILESTONE_A,
                storage_path: `${PROJECT_A}/${MILESTONE_A}/private-object.jpg`,
                duplicate_match_submission_id: MATCHED_SUB_B,
              },
            });
          }
          // Matched submission belongs to PROJECT_B (outside MANAGER_1 scope)
          return makeQueryBuilder({
            data: {
              id: MATCHED_SUB_B,
              project_id: PROJECT_B,
              milestone_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              worker_id: WORKER_1,
              storage_path: `${PROJECT_B}/secret-other.jpg`,
              received_at: "2026-12-01T10:00:00Z",
            },
          });
        }
        return makeQueryBuilder({ data: null });
      }),
      rpc: vi.fn(async () => ({
        data: [
          {
            submission_id: SUBMISSION_A,
            captured_latitude: 34.1478,
            captured_longitude: -118.1445,
            site_latitude: 34.1479,
            site_longitude: -118.1446,
            site_radius_meters: 100,
            site_timezone: "America/Los_Angeles",
          },
        ],
        error: null,
      })),
      storage: {
        from: vi.fn(() => ({ createSignedUrl })),
      },
    });

    let serverSubmissionCalls = 0;
    mockCreateServerSupabaseClient.mockResolvedValue({
      from: vi.fn((table: string) => {
        if (table === "submissions") {
          serverSubmissionCalls += 1;
          if (serverSubmissionCalls === 1) {
            return makeQueryBuilder({
              data: {
                id: SUBMISSION_A,
                project_id: PROJECT_A,
                milestone_id: MILESTONE_A,
                worker_id: WORKER_1,
                attempt_number: 1,
                mime_type: "image/jpeg",
                file_size_bytes: 245000,
                image_width: 1600,
                image_height: 1200,
                captured_at: "2026-12-06T07:48:00Z",
                received_at: "2026-12-06T07:48:12Z",
                gps_accuracy_meters: 5.4,
                distance_from_site_meters: 18.2,
                location_status: "inside",
                sha256: "a".repeat(64),
                phash: "1234567890123456",
                phash_version: "dct64-v1",
                duplicate_status: "similar_match",
                duplicate_match_submission_id: MATCHED_SUB_B,
                duplicate_hamming_distance: 6,
                review_status: "pending_review",
                worker_notes: "West parapet rails installed.",
              },
            });
          }
          // 2nd call loads milestone submission attempts list
          return makeQueryBuilder({
            data: [
              {
                id: SUBMISSION_A,
                attempt_number: 1,
                review_status: "pending_review",
                duplicate_status: "similar_match",
                location_status: "inside",
                received_at: "2026-12-06T07:48:12Z",
              },
            ],
          });
        }
        if (table === "projects") {
          return makeQueryBuilder({
            data: { id: PROJECT_A, name: "SunPeak Phase II", code: "SP-02" },
          });
        }
        if (table === "project_policies") {
          return makeQueryBuilder({
            data: {
              allow_manager_self_approval: false,
              duplicate_check_scope: "global",
              phash_hamming_threshold: 10,
            },
          });
        }
        if (table === "milestones") {
          return makeQueryBuilder({
            data: {
              id: MILESTONE_A,
              project_id: PROJECT_A,
              site_id: SITE_A,
              title: "Roof Mounting Rails",
              description: "Verify parapet anchor bolts.",
              due_at: "2026-12-10T18:00:00Z",
              status: "submitted",
              submission_count: 1,
              reviewed_by: null,
              reviewed_at: null,
              review_notes: null,
            },
          });
        }
        if (table === "sites") {
          return makeQueryBuilder({
            data: {
              id: SITE_A,
              name: "Site B-02",
              address: "Pasadena, CA",
              radius_meters: 100,
              timezone: "America/Los_Angeles",
            },
          });
        }
        if (table === "milestone_status_history") {
          return makeQueryBuilder({
            data: [
              {
                id: "hist-1",
                submission_id: SUBMISSION_A,
                old_status: "pending",
                new_status: "submitted",
                actor_id: WORKER_1,
                reason: null,
                metadata: { attempt_number: 1 },
                created_at: "2026-12-06T07:48:12Z",
              },
            ],
          });
        }
        if (table === "profiles") {
          return makeQueryBuilder({
            data: [
              {
                id: WORKER_1,
                full_name: "Devon Brooks",
                email: "devon@field.test",
              },
            ],
          });
        }
        return makeQueryBuilder({ data: [] });
      }),
    });

    // Authorized on PROJECT_A, NOT authorized on PROJECT_B
    mockVerifyProjectRole.mockImplementation(async (projId: string) =>
      projId === PROJECT_A ? "manager" : null
    );

    const res = await getManagerSubmissionDetail(MANAGER_1, SUBMISSION_A);
    expect(res.ok).toBe(true);
    if (res.ok) {
      // Signed URL minted with exact short-lived TTL (120s) ONLY once (not for unauthorized PROJECT_B)
      expect(createSignedUrl).toHaveBeenCalledTimes(1);
      expect(createSignedUrl).toHaveBeenCalledWith(
        `${PROJECT_A}/${MILESTONE_A}/private-object.jpg`,
        SIGNED_EVIDENCE_URL_TTL_SECONDS
      );
      expect(res.data.signedImageUrl).toBe(
        "https://storage.example/signed-token?exp=120"
      );

      // Private storage_path MUST NEVER appear anywhere in serialized output
      const serialized = JSON.stringify(res.data);
      expect(serialized).not.toContain("private-object.jpg");
      expect(serialized).not.toContain("storage_path");
      expect(serialized).not.toContain("secret-other.jpg");

      // Cross-project matched evidence must be redacted cleanly
      expect(res.data.integrity.matchedEvidence?.crossProjectRedacted).toBe(true);
      expect(res.data.integrity.matchedEvidence?.signedImageUrl).toBeNull();
      expect(res.data.integrity.matchedEvidence?.matchedSubmissionId).toBeNull();

      // Clear separation of System Verification vs Manager Review
      expect(res.data.systemVerificationStatus).toBe("needs_review");
      expect(res.data.reviewStatus).toBe("pending_review");
      expect(res.data.attempts).toHaveLength(1);
      expect(res.data.auditHistory).toHaveLength(1);
    }
  });

  it("executes atomic rejection transition with mandatory reason preserved in response", async () => {
    mockVerifyProjectRole.mockResolvedValueOnce("manager");
    const rpcSpy = vi.fn(async () => ({
      data: {
        ok: true,
        status: 200,
        replayed: false,
        data: {
          milestone_id: MILESTONE_A,
          submission_id: SUBMISSION_A,
          attempt_number: 1,
          old_status: "submitted",
          new_status: "rejected",
          review_status: "rejected",
          reason: "Mounting bracket obscured by shadow; recapture close-up.",
          reviewed_by: MANAGER_1,
          reviewed_at: "2026-12-06T09:15:00Z",
        },
      },
      error: null,
    }));

    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: SUBMISSION_A,
            project_id: PROJECT_A,
            milestone_id: MILESTONE_A,
          },
        })
      ),
      rpc: rpcSpy,
    });

    const rejectRes = await submitManagerReviewDecision({
      actorId: MANAGER_1,
      submissionId: SUBMISSION_A,
      decision: "rejected",
      reason: "Mounting bracket obscured by shadow; recapture close-up.",
      idempotencyKey: "rev-reject-001",
    });

    expect(rejectRes.ok).toBe(true);
    if (rejectRes.ok) {
      expect(rejectRes.data.new_status).toBe("rejected");
      expect(rejectRes.data.reason).toBe(
        "Mounting bracket obscured by shadow; recapture close-up."
      );
      expect(rejectRes.replayed).toBe(false);
    }
    expect(rpcSpy).toHaveBeenCalledWith(
      "review_milestone_atomic",
      expect.objectContaining({
        p_decision: "rejected",
        p_reason: "Mounting bracket obscured by shadow; recapture close-up.",
      })
    );
  });

  it("handles atomic approval, idempotent replay, idempotency conflict (409), competing simultaneous decisions (409), and self-approval denial (403)", async () => {
    // In-memory simulation of the locked PostgreSQL state behind review_milestone_atomic
    let milestoneStatus: "submitted" | "approved" | "rejected" = "submitted";
    let submissionReviewStatus: "pending_review" | "approved" | "rejected" =
      "pending_review";
    const idempotencyStore = new Map<
      string,
      { requestHash: string; body: Record<string, unknown> }
    >();

    mockVerifyProjectRole.mockResolvedValue("manager");

    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: SUBMISSION_A,
            project_id: PROJECT_A,
            milestone_id: MILESTONE_A,
          },
        })
      ),
      rpc: vi.fn(async (_fn: string, args: Record<string, unknown>) => {
        const actorId = String(args.p_actor_id);
        const decision = String(args.p_decision) as "approved" | "rejected";
        const reason = String(args.p_reason ?? "");
        const key = String(args.p_idempotency_key);
        const hash = String(args.p_request_hash);
        const storeKey = `${actorId}:${MILESTONE_A}:${key}`;

        // 1) Idempotency lookup under FOR UPDATE lock
        const existing = idempotencyStore.get(storeKey);
        if (existing) {
          if (existing.requestHash === hash) {
            return {
              data: { ok: true, status: 200, replayed: true, data: existing.body },
              error: null,
            };
          }
          return {
            data: {
              ok: false,
              status: 409,
              code: "IDEMPOTENCY_CONFLICT",
              message: "Idempotency key already used with a different decision payload",
            },
            error: null,
          };
        }

        // 2) Self-approval block when worker == actor
        if (actorId === WORKER_1) {
          return {
            data: {
              ok: false,
              status: 403,
              code: "SELF_APPROVAL_FORBIDDEN",
              message: "Project policy blocks self-approval",
            },
            error: null,
          };
        }

        // 3) Locked state check (blocks simultaneous competing manager decision!)
        if (milestoneStatus !== "submitted" || submissionReviewStatus !== "pending_review") {
          return {
            data: {
              ok: false,
              status: 409,
              code: "INVALID_STATE_TRANSITION",
              message: `Cannot ${decision} milestone from current status "${milestoneStatus}"`,
              current_status: milestoneStatus,
            },
            error: null,
          };
        }

        // 4) Commit transition atomically
        milestoneStatus = decision;
        submissionReviewStatus = decision;
        const body = {
          milestone_id: MILESTONE_A,
          submission_id: SUBMISSION_A,
          old_status: "submitted",
          new_status: decision,
          review_status: decision,
          reason: reason || null,
          reviewed_by: actorId,
          reviewed_at: "2026-12-06T09:00:00Z",
        };
        idempotencyStore.set(storeKey, { requestHash: hash, body });
        return {
          data: { ok: true, status: 200, replayed: false, data: body },
          error: null,
        };
      }),
    });

    // Self-approval blocked (403)
    const selfRes = await submitManagerReviewDecision({
      actorId: WORKER_1,
      submissionId: SUBMISSION_A,
      decision: "approved",
      reason: "",
      idempotencyKey: "rev-self-attempt-1",
    });
    expect(selfRes.ok).toBe(false);
    if (!selfRes.ok) {
      expect(selfRes.status).toBe(403);
      expect(selfRes.code).toBe("SELF_APPROVAL_FORBIDDEN");
    }

    // Two competing managers race simultaneously: Manager 1 approves, Manager 2 rejects!
    const [m1First, m2Competing] = await Promise.all([
      submitManagerReviewDecision({
        actorId: MANAGER_1,
        submissionId: SUBMISSION_A,
        decision: "approved",
        reason: "Verified bolts & alignment.",
        idempotencyKey: "rev-mgr1-key-001",
      }),
      submitManagerReviewDecision({
        actorId: MANAGER_2,
        submissionId: SUBMISSION_A,
        decision: "rejected",
        reason: "Competing manager attempted rejection.",
        idempotencyKey: "rev-mgr2-key-001",
      }),
    ]);

    expect(m1First.ok).toBe(true);
    if (m1First.ok) {
      expect(m1First.replayed).toBe(false);
      expect(m1First.data.new_status).toBe("approved");
    }

    expect(m2Competing.ok).toBe(false);
    if (!m2Competing.ok) {
      expect(m2Competing.status).toBe(409);
      expect(m2Competing.code).toBe("INVALID_STATE_TRANSITION");
    }

    // Exact retry by Manager 1 with same key + same payload replays safely (200, replayed=true)
    const m1Replay = await submitManagerReviewDecision({
      actorId: MANAGER_1,
      submissionId: SUBMISSION_A,
      decision: "approved",
      reason: "Verified bolts & alignment.",
      idempotencyKey: "rev-mgr1-key-001",
    });
    expect(m1Replay.ok).toBe(true);
    if (m1Replay.ok) {
      expect(m1Replay.replayed).toBe(true);
    }

    // Reusing Manager 1's key with a DIFFERENT decision payload returns 409 IDEMPOTENCY_CONFLICT
    const m1Conflict = await submitManagerReviewDecision({
      actorId: MANAGER_1,
      submissionId: SUBMISSION_A,
      decision: "rejected",
      reason: "Changed mind with reused key.",
      idempotencyKey: "rev-mgr1-key-001",
    });
    expect(m1Conflict.ok).toBe(false);
    if (!m1Conflict.ok) {
      expect(m1Conflict.status).toBe(409);
      expect(m1Conflict.code).toBe("IDEMPOTENCY_CONFLICT");
    }
  });

  it("blocks worker from calling decision route on their own project with 403 and rejects empty rejection reason with 400", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: WORKER_1,
      email: "devon@field.test",
      profile: null,
    });

    // Empty rejection reason fails Zod validation with 400 before touching DB
    const badReasonRes = await postDecisionRoute(
      new Request(
        `https://audittrail.test/api/manager/reviews/${SUBMISSION_A}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: "rejected",
            reason: "",
            idempotencyKey: "rev-empty-reason",
          }),
        }
      ),
      { params: Promise.resolve({ submissionId: SUBMISSION_A }) }
    );
    expect(badReasonRes.status).toBe(400);

    // Worker attempting valid approve request is denied with 403 by verifyProjectRole
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() =>
        makeQueryBuilder({
          data: {
            id: SUBMISSION_A,
            project_id: PROJECT_A,
            milestone_id: MILESTONE_A,
          },
        })
      ),
    });
    mockVerifyProjectRole.mockResolvedValueOnce(null);

    const workerApproveRes = await postDecisionRoute(
      new Request(
        `https://audittrail.test/api/manager/reviews/${SUBMISSION_A}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: "approved",
            reason: "",
            idempotencyKey: "rev-worker-attempt",
          }),
        }
      ),
      { params: Promise.resolve({ submissionId: SUBMISSION_A }) }
    );
    expect(workerApproveRes.status).toBe(403);
  });
});
