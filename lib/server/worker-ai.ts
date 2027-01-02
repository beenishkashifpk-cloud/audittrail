import "server-only";

import crypto from "node:crypto";
import { z } from "zod";
import { extractStrictJsonObject } from "@/lib/domain/ai-intelligence";
import {
  sanitizeUserFacingDescription,
  sanitizeWorkerRetakeNote,
} from "@/lib/domain/display-text";
import { formatMilestoneStatusLabel } from "@/lib/domain/manager-labels";
import { formatSubmissionCode } from "@/lib/domain/reviews";
import { canSubmitForMilestone } from "@/lib/domain/state-machine";
import type { DuplicateStatus, LocationStatus, MilestoneStatus } from "@/lib/domain/types";
import {
  NO_CLEAR_MANAGER_REASON_MESSAGE,
  WORKER_AI_PROMPT_VERSION,
  buildWorkerAssistantMessages,
  buildWorkerGuidanceMessages,
  buildWorkerPhotoCheckMessages,
  buildWorkerRejectionExplanationMessages,
  formatWorkerAiError,
  isClearManagerRejectionReason,
  resolveSafeWorkerActions,
  workerAssistantAiRawSchema,
  workerGuidanceResultSchema,
  workerPhotoCheckResultSchema,
  workerRejectionExplanationSchema,
  type WorkerAssistantResponsePayload,
  type WorkerGuidanceResponse,
  type WorkerPhotoCheckResponse,
  type WorkerPortfolioContext,
  type WorkerRejectionExplanationResponse,
} from "@/lib/domain/worker-ai";
import { formatWorkerLocationLabel } from "@/lib/domain/worker-labels";
import { sanitizeImageForAi } from "@/lib/server/ai-evidence";
import { getUserProjectMemberships, verifyProjectRole } from "@/lib/server/auth";
import {
  AI_WORKER_QUOTA_ENDPOINT,
  countTotalDailyAiCalls,
  getAiRuntimeConfig,
  invokeCloudflareAi,
  recordAiProviderCall,
} from "@/lib/server/cloudflare-ai";
import {
  ImageValidationError,
  MAX_EVIDENCE_BYTES,
  validateUploadedImageBytes,
} from "@/lib/server/image-validation";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const workerGuidanceCache = new Map<string, CacheEntry<WorkerGuidanceResponse["guidance"]>>();
const workerPhotoCache = new Map<string, CacheEntry<NonNullable<WorkerPhotoCheckResponse["result"]>>>();
const workerRejectionCache = new Map<
  string,
  CacheEntry<NonNullable<WorkerRejectionExplanationResponse["explanation"]>>
>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

interface AuthorizedWorkerMilestone {
  milestoneId: string;
  projectId: string;
  projectName: string;
  siteId: string;
  siteName: string;
  siteRadiusMeters: number;
  title: string;
  sanitizedDescription: string | null;
  dueAt: string;
  status: MilestoneStatus;
  submissionCount: number;
  sanitizedRetakeNote: string | null;
}

async function resolveAuthorizedWorkerMilestone(
  userId: string,
  milestoneId: string
): Promise<
  | { ok: true; data: AuthorizedWorkerMilestone }
  | { ok: false; status: number; code: string; message: string }
> {
  if (!uuidSchema.safeParse(milestoneId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_MILESTONE_ID",
      message: "The selected task could not be verified.",
    };
  }

  const admin = createAdminSupabaseClient();
  const [milestoneRes, assignmentRes] = await Promise.all([
    admin
      .from("milestones")
      .select(
        "id, project_id, site_id, title, description, due_at, status, submission_count, review_notes"
      )
      .eq("id", milestoneId)
      .maybeSingle(),
    admin
      .from("milestone_assignments")
      .select("id")
      .eq("milestone_id", milestoneId)
      .eq("worker_id", userId)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  if (milestoneRes.error) {
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Something went wrong. Please try again.",
    };
  }

  if (!milestoneRes.data) {
    return {
      ok: false,
      status: 404,
      code: "MILESTONE_NOT_FOUND",
      message: "That task could not be found.",
    };
  }

  const role = await verifyProjectRole(
    milestoneRes.data.project_id as string,
    userId,
    ["worker"]
  );
  if (!role || !assignmentRes.data) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "You can only view assistance for tasks assigned to you.",
    };
  }

  const [projRes, siteRes] = await Promise.all([
    admin
      .from("projects")
      .select("name")
      .eq("id", milestoneRes.data.project_id)
      .maybeSingle(),
    admin
      .from("sites")
      .select("name, radius_meters")
      .eq("id", milestoneRes.data.site_id)
      .maybeSingle(),
  ]);

  return {
    ok: true,
    data: {
      milestoneId: String(milestoneRes.data.id),
      projectId: String(milestoneRes.data.project_id),
      projectName: String(projRes.data?.name ?? "Assigned Project"),
      siteId: String(milestoneRes.data.site_id),
      siteName: String(siteRes.data?.name ?? "Project site"),
      siteRadiusMeters: Number(siteRes.data?.radius_meters ?? 150),
      title: String(milestoneRes.data.title),
      sanitizedDescription: sanitizeUserFacingDescription(
        typeof milestoneRes.data.description === "string"
          ? milestoneRes.data.description
          : null
      ),
      dueAt: String(milestoneRes.data.due_at),
      status: milestoneRes.data.status as MilestoneStatus,
      submissionCount: Number(milestoneRes.data.submission_count ?? 0),
      sanitizedRetakeNote:
        milestoneRes.data.status === "rejected"
          ? sanitizeWorkerRetakeNote(
              typeof milestoneRes.data.review_notes === "string"
                ? milestoneRes.data.review_notes
                : null
            )
          : null,
    },
  };
}

/**
 * Feature A: Optional pre-submission photo quality check for assigned Workers.
 * Never saves/modifies the original image and never blocks submission if AI fails.
 */
export async function runWorkerPreSubmitPhotoCheck(params: {
  actorId: string;
  milestoneId: string;
  fileSizeBytes: number;
  bytes: Uint8Array;
}): Promise<
  | { ok: true; data: WorkerPhotoCheckResponse }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, milestoneId, fileSizeBytes, bytes } = params;

  const taskAuth = await resolveAuthorizedWorkerMilestone(actorId, milestoneId);
  if (!taskAuth.ok) return taskAuth;

  if (fileSizeBytes > MAX_EVIDENCE_BYTES || bytes.byteLength > MAX_EVIDENCE_BYTES) {
    return {
      ok: false,
      status: 400,
      code: "FILE_TOO_LARGE",
      message: formatWorkerAiError("FILE_TOO_LARGE", "photo"),
    };
  }

  let validated;
  try {
    validated = validateUploadedImageBytes(bytes);
  } catch (err) {
    if (err instanceof ImageValidationError) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_IMAGE",
        message: formatWorkerAiError("INVALID_IMAGE", "photo"),
      };
    }
    return {
      ok: false,
      status: 400,
      code: "INVALID_IMAGE",
      message: formatWorkerAiError("INVALID_IMAGE", "photo"),
    };
  }

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatWorkerAiError("AI_NOT_CONFIGURED", "photo"),
    };
  }

  const cacheKey = `${actorId}:${milestoneId}:${validated.sha256}:${cfg.activeModelId}:${WORKER_AI_PROMPT_VERSION}`;
  const cachedResult = getCached(workerPhotoCache, cacheKey);
  if (cachedResult) {
    const dailyUsed = await countTotalDailyAiCalls();
    return {
      ok: true,
      data: {
        available: true,
        cached: true,
        result: cachedResult,
        fallbackMessage: null,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/worker/ai/photo-check",
    limit: 15,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatWorkerAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
        "photo"
      ),
    };
  }

  const dailyUsed = await countTotalDailyAiCalls();
  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatWorkerAiError("APP_DAILY_CAP_REACHED", "photo"),
    };
  }

  const existingFlight = inFlightRequests.get(cacheKey) as
    | Promise<
        | { ok: true; data: WorkerPhotoCheckResponse }
        | { ok: false; status: number; code: string; message: string }
      >
    | undefined;
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async (): Promise<
    | { ok: true; data: WorkerPhotoCheckResponse }
    | { ok: false; status: number; code: string; message: string }
  > => {
    let sanitized;
    try {
      sanitized = await sanitizeImageForAi(bytes);
    } catch {
      return {
        ok: false,
        status: 400,
        code: "INVALID_IMAGE",
        message: formatWorkerAiError("INVALID_IMAGE", "photo"),
      };
    }

    const messages = buildWorkerPhotoCheckMessages({
      taskTitle: taskAuth.data.title,
      taskDescription: taskAuth.data.sanitizedDescription,
      imageDataUri: sanitized.dataUri,
    });

    await recordAiProviderCall(actorId, AI_WORKER_QUOTA_ENDPOINT);
    const aiResp = await invokeCloudflareAi({
      accountId: cfg.accountId,
      apiToken: cfg.apiToken,
      modelId: cfg.activeModelId,
      messages,
      maxTokens: 600,
    });

    if (!aiResp.ok) {
      return {
        ok: false,
        status: aiResp.httpStatus,
        code: aiResp.errorCode ?? "PROVIDER_UNAVAILABLE",
        message: formatWorkerAiError(aiResp.errorCode, "photo"),
      };
    }

    const parsed = extractStrictJsonObject(
      aiResp.textOutput,
      workerPhotoCheckResultSchema
    );
    if (!parsed.ok) {
      return {
        ok: false,
        status: 502,
        code: parsed.code,
        message: formatWorkerAiError(parsed.code, "photo"),
      };
    }

    setCached(workerPhotoCache, cacheKey, parsed.data);
    return {
      ok: true,
      data: {
        available: true,
        cached: false,
        result: parsed.data,
        fallbackMessage: null,
        dailyRemaining: Math.max(0, cfg.dailyLimit - (dailyUsed + 1)),
        dailyLimit: cfg.dailyLimit,
      },
    };
  })().finally(() => {
    inFlightRequests.delete(cacheKey);
  });

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

/**
 * Feature B: Task-aware pre-submission guidance based strictly on assigned task details.
 */
export async function runWorkerSubmissionGuidance(params: {
  actorId: string;
  milestoneId: string;
}): Promise<
  | { ok: true; data: WorkerGuidanceResponse }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, milestoneId } = params;
  const taskAuth = await resolveAuthorizedWorkerMilestone(actorId, milestoneId);
  if (!taskAuth.ok) return taskAuth;

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatWorkerAiError("AI_NOT_CONFIGURED", "guidance"),
    };
  }

  const contextHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        milestoneId,
        title: taskAuth.data.title,
        desc: taskAuth.data.sanitizedDescription,
        retake: taskAuth.data.sanitizedRetakeNote,
        modelId: cfg.activeModelId,
        v: WORKER_AI_PROMPT_VERSION,
      })
    )
    .digest("hex");
  const cacheKey = `guidance:${actorId}:${contextHash}`;

  const cachedGuidance = getCached(workerGuidanceCache, cacheKey);
  if (cachedGuidance) {
    const dailyUsed = await countTotalDailyAiCalls();
    return {
      ok: true,
      data: {
        milestoneId: taskAuth.data.milestoneId,
        milestoneTitle: taskAuth.data.title,
        projectName: taskAuth.data.projectName,
        siteName: taskAuth.data.siteName,
        hasTaskDescription: Boolean(taskAuth.data.sanitizedDescription),
        cached: true,
        guidance: cachedGuidance,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  // Missing description guard: return honest missing-info guidance immediately without inventing specs
  if (!taskAuth.data.sanitizedDescription && !taskAuth.data.sanitizedRetakeNote) {
    const dailyUsed = await countTotalDailyAiCalls();
    return {
      ok: true,
      data: {
        milestoneId: taskAuth.data.milestoneId,
        milestoneTitle: taskAuth.data.title,
        projectName: taskAuth.data.projectName,
        siteName: taskAuth.data.siteName,
        hasTaskDescription: false,
        cached: false,
        guidance: {
          what_to_submit: `Take a clear site photo showing "${taskAuth.data.title}" at ${taskAuth.data.siteName}.`,
          what_photo_should_show: [
            `Work area for ${taskAuth.data.title} clearly centered and in focus.`,
          ],
          what_to_include: [
            "Capture your location at the site before opening the camera.",
            "Add a short note describing what work is shown.",
          ],
          clarity_tips: [
            "Stand where the lighting is clear and hold the camera steady.",
            "Make sure tools or hands do not block the work area.",
          ],
          missing_information_note:
            "More task information is needed. Your Manager has not added extra photo instructions for this task yet — ask them if you are unsure what angle to show.",
        },
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/worker/ai/submission-guidance",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatWorkerAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
        "guidance"
      ),
    };
  }

  const dailyUsed = await countTotalDailyAiCalls();
  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatWorkerAiError("APP_DAILY_CAP_REACHED", "guidance"),
    };
  }

  const messages = buildWorkerGuidanceMessages({
    taskTitle: taskAuth.data.title,
    taskDescription: taskAuth.data.sanitizedDescription,
    siteName: taskAuth.data.siteName,
    projectName: taskAuth.data.projectName,
    siteRadiusMeters: taskAuth.data.siteRadiusMeters,
    retakeNote: taskAuth.data.sanitizedRetakeNote,
  });

  await recordAiProviderCall(actorId, AI_WORKER_QUOTA_ENDPOINT);
  const aiResp = await invokeCloudflareAi({
    accountId: cfg.accountId,
    apiToken: cfg.apiToken,
    modelId: cfg.activeModelId,
    messages,
    maxTokens: 550,
  });

  if (!aiResp.ok) {
    return {
      ok: false,
      status: aiResp.httpStatus,
      code: aiResp.errorCode ?? "PROVIDER_UNAVAILABLE",
      message: formatWorkerAiError(aiResp.errorCode, "guidance"),
    };
  }

  const parsed = extractStrictJsonObject(
    aiResp.textOutput,
    workerGuidanceResultSchema
  );
  if (!parsed.ok) {
    return {
      ok: false,
      status: 502,
      code: parsed.code,
      message: formatWorkerAiError(parsed.code, "guidance"),
    };
  }

  setCached(workerGuidanceCache, cacheKey, parsed.data);
  return {
    ok: true,
    data: {
      milestoneId: taskAuth.data.milestoneId,
      milestoneTitle: taskAuth.data.title,
      projectName: taskAuth.data.projectName,
      siteName: taskAuth.data.siteName,
      hasTaskDescription: Boolean(taskAuth.data.sanitizedDescription),
      cached: false,
      guidance: parsed.data,
      dailyRemaining: Math.max(0, cfg.dailyLimit - (dailyUsed + 1)),
      dailyLimit: cfg.dailyLimit,
    },
  };
}

/**
 * Feature C: Plain-English rejection explanation grounded strictly in the Manager's real reason.
 * Only accessible to the owning Worker on an authorized project. Never modifies review_status.
 */
export async function runWorkerRejectionExplanation(params: {
  actorId: string;
  submissionId: string;
}): Promise<
  | { ok: true; data: WorkerRejectionExplanationResponse }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, submissionId } = params;
  if (!uuidSchema.safeParse(submissionId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SUBMISSION_ID",
      message: "The selected submission link is not valid.",
    };
  }

  const admin = createAdminSupabaseClient();
  const { data: subRow, error: subErr } = await admin
    .from("submissions")
    .select(
      "id, project_id, milestone_id, worker_id, location_status, duplicate_status, review_status"
    )
    .eq("id", submissionId)
    .maybeSingle();

  if (subErr) {
    return {
      ok: false,
      status: 500,
      code: "LOOKUP_FAILED",
      message: "Something went wrong. Please try again.",
    };
  }

  if (!subRow) {
    return {
      ok: false,
      status: 404,
      code: "SUBMISSION_NOT_FOUND",
      message: "That photo submission could not be found.",
    };
  }

  // Strict ownership check: a Worker can NEVER inspect or explain another Worker's submission
  if (subRow.worker_id !== actorId) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "You can only view explanations for your own submissions.",
    };
  }

  const role = await verifyProjectRole(subRow.project_id as string, actorId, [
    "worker",
  ]);
  if (!role) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "You do not have Worker access for this project.",
    };
  }

  if (subRow.review_status !== "rejected") {
    return {
      ok: false,
      status: 409,
      code: "NOT_REJECTED",
      message: "This explanation is only for photos sent back for a retake.",
    };
  }

  const [milestoneRes, historyRes] = await Promise.all([
    admin
      .from("milestones")
      .select("id, title, description, status, review_notes")
      .eq("id", subRow.milestone_id)
      .maybeSingle(),
    admin
      .from("milestone_status_history")
      .select("reason")
      .eq("submission_id", submissionId)
      .eq("new_status", "rejected")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const rawHistoryReason =
    typeof historyRes.data?.reason === "string" ? historyRes.data.reason : null;
  const rawMilestoneNote =
    milestoneRes.data?.status === "rejected" &&
    typeof milestoneRes.data?.review_notes === "string"
      ? milestoneRes.data.review_notes
      : null;

  const cleanReason = sanitizeWorkerRetakeNote(rawHistoryReason ?? rawMilestoneNote);
  const cfg = getAiRuntimeConfig();
  const dailyUsed =
    cfg.enabled && cfg.configured ? await countTotalDailyAiCalls() : 0;

  // Critical Rule: If Manager did not provide a clear reason, NEVER invent one.
  if (!isClearManagerRejectionReason(cleanReason)) {
    return {
      ok: true,
      data: {
        submissionId,
        milestoneId: String(subRow.milestone_id),
        hasClearManagerReason: false,
        managerReason: null,
        aiGenerated: false,
        explanation: null,
        fallbackMessage: NO_CLEAR_MANAGER_REASON_MESSAGE,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatWorkerAiError("AI_NOT_CONFIGURED", "rejection"),
    };
  }

  const reasonHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        submissionId,
        cleanReason,
        modelId: cfg.activeModelId,
        v: WORKER_AI_PROMPT_VERSION,
      })
    )
    .digest("hex");
  const cacheKey = `reject:${actorId}:${reasonHash}`;

  const cachedExplanation = getCached(workerRejectionCache, cacheKey);
  if (cachedExplanation) {
    return {
      ok: true,
      data: {
        submissionId,
        milestoneId: String(subRow.milestone_id),
        hasClearManagerReason: true,
        managerReason: cleanReason,
        aiGenerated: true,
        explanation: cachedExplanation,
        fallbackMessage: null,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/worker/ai/rejection-explanation",
    limit: 15,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatWorkerAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
        "rejection"
      ),
    };
  }

  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatWorkerAiError("APP_DAILY_CAP_REACHED", "rejection"),
    };
  }

  const messages = buildWorkerRejectionExplanationMessages({
    taskTitle: String(milestoneRes.data?.title ?? "Assigned Task"),
    taskDescription: sanitizeUserFacingDescription(
      typeof milestoneRes.data?.description === "string"
        ? milestoneRes.data.description
        : null
    ),
    managerReason: cleanReason,
    locationLabel: formatWorkerLocationLabel(
      (subRow.location_status as LocationStatus) ?? "unavailable"
    ),
    duplicateFlagged:
      (subRow.duplicate_status as DuplicateStatus | null) !== "none",
  });

  await recordAiProviderCall(actorId, AI_WORKER_QUOTA_ENDPOINT);
  const aiResp = await invokeCloudflareAi({
    accountId: cfg.accountId,
    apiToken: cfg.apiToken,
    modelId: cfg.activeModelId,
    messages,
    maxTokens: 550,
  });

  if (!aiResp.ok) {
    return {
      ok: false,
      status: aiResp.httpStatus,
      code: aiResp.errorCode ?? "PROVIDER_UNAVAILABLE",
      message: formatWorkerAiError(aiResp.errorCode, "rejection"),
    };
  }

  const parsed = extractStrictJsonObject(
    aiResp.textOutput,
    workerRejectionExplanationSchema
  );
  if (!parsed.ok) {
    return {
      ok: false,
      status: 502,
      code: parsed.code,
      message: formatWorkerAiError(parsed.code, "rejection"),
    };
  }

  setCached(workerRejectionCache, cacheKey, parsed.data);
  return {
    ok: true,
    data: {
      submissionId,
      milestoneId: String(subRow.milestone_id),
      hasClearManagerReason: true,
      managerReason: cleanReason,
      aiGenerated: true,
      explanation: parsed.data,
      fallbackMessage: null,
      dailyRemaining: Math.max(0, cfg.dailyLimit - (dailyUsed + 1)),
      dailyLimit: cfg.dailyLimit,
    },
  };
}

/**
 * Feature D: Context-aware Worker Task Assistant restricted strictly to
 * the authenticated Worker's own assigned milestones and own submissions.
 */
export async function askWorkerTaskAssistant(params: {
  actorId: string;
  question: string;
  milestoneId?: string | null;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<
  | { ok: true; data: WorkerAssistantResponsePayload }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, question, milestoneId = null, history = [] } = params;

  const memberships = await getUserProjectMemberships(actorId);
  const workerProjectIds = memberships
    .filter((m) => m.role === "worker")
    .map((m) => m.project_id);

  if (workerProjectIds.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only assigned Workers can use the Work Assistant.",
    };
  }

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatWorkerAiError("AI_NOT_CONFIGURED", "assistant"),
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/worker/ai/assistant",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatWorkerAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
        "assistant"
      ),
    };
  }

  const supabase = await createServerSupabaseClient();
  const [assignedRes, subsRes] = await Promise.all([
    supabase.rpc("get_worker_assigned_milestones"),
    supabase
      .from("submissions")
      .select("id, milestone_id, project_id, review_status, received_at")
      .eq("worker_id", actorId)
      .in("project_id", workerProjectIds)
      .order("received_at", { ascending: false })
      .limit(25),
  ]);

  const rawAssigned =
    (assignedRes.data as Array<{
      milestone_id: string;
      project_id: string;
      project_name: string;
      site_name: string;
      site_radius_meters: number;
      title: string;
      description: string | null;
      due_at: string;
      status: MilestoneStatus;
      submission_count: number;
      review_notes: string | null;
      max_resubmissions: number | null;
    }> | null) ?? [];

  if (milestoneId) {
    const allowedMilestone = rawAssigned.some(
      (m) => m.milestone_id === milestoneId
    );
    if (!allowedMilestone) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "You are not assigned to that task.",
      };
    }
  }

  const scopedTasks = milestoneId
    ? rawAssigned.filter((m) => m.milestone_id === milestoneId)
    : rawAssigned;

  const dailyUsed = await countTotalDailyAiCalls();
  if (scopedTasks.length === 0) {
    return {
      ok: true,
      data: {
        answer:
          "You do not have any tasks assigned yet. Check with your Project Manager when work is ready for photos.",
        actionLinks: [{ label: "View My Tasks", href: "/worker" }],
        missingInformationNote: "No assigned tasks were found on your account.",
        followUpQuestions: [],
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
      },
    };
  }

  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatWorkerAiError("APP_DAILY_CAP_REACHED", "assistant"),
    };
  }

  const taskById = new Map(scopedTasks.map((m) => [m.milestone_id, m]));
  const eligibleCaptureIds = new Set(
    scopedTasks
      .filter(
        (m) =>
          canSubmitForMilestone({
            status: m.status,
            submissionCount: Number(m.submission_count ?? 0),
            maxResubmissions: m.max_resubmissions,
          }).allowed
      )
      .map((m) => m.milestone_id)
  );

  const workerContext: WorkerPortfolioContext = {
    assignedTasks: scopedTasks.slice(0, 12).map((m) => ({
      milestoneId: m.milestone_id,
      title: m.title,
      description: sanitizeUserFacingDescription(m.description),
      projectName: m.project_name,
      siteName: m.site_name,
      siteRadiusMeters: Number(m.site_radius_meters),
      dueDate: String(m.due_at).slice(0, 10),
      statusLabel: formatMilestoneStatusLabel(m.status),
      canSubmitNow: eligibleCaptureIds.has(m.milestone_id),
      retakeNote:
        m.status === "rejected" ? sanitizeWorkerRetakeNote(m.review_notes) : null,
    })),
    recentOwnSubmissions: (subsRes.data ?? []).slice(0, 12).map((s) => {
      const m = taskById.get(s.milestone_id as string);
      return {
        submissionCode: formatSubmissionCode(String(s.id)),
        milestoneId: String(s.milestone_id),
        milestoneTitle: m?.title ?? "Assigned Task",
        projectName: m?.project_name ?? "Assigned Project",
        statusLabel:
          s.review_status === "approved"
            ? "Approved"
            : s.review_status === "rejected"
            ? "Needs retake"
            : s.review_status === "superseded"
            ? "Older upload"
            : "Waiting for manager check",
        receivedDate: String(s.received_at).slice(0, 10),
        retakeNote:
          s.review_status === "rejected"
            ? sanitizeWorkerRetakeNote(m?.review_notes)
            : null,
      };
    }),
  };

  const messages = buildWorkerAssistantMessages({
    question,
    context: workerContext,
    history,
  });

  await recordAiProviderCall(actorId, AI_WORKER_QUOTA_ENDPOINT);
  const aiResp = await invokeCloudflareAi({
    accountId: cfg.accountId,
    apiToken: cfg.apiToken,
    modelId: cfg.activeModelId,
    messages,
    maxTokens: 600,
  });

  if (!aiResp.ok) {
    return {
      ok: false,
      status: aiResp.httpStatus,
      code: aiResp.errorCode ?? "PROVIDER_UNAVAILABLE",
      message: formatWorkerAiError(aiResp.errorCode, "assistant"),
    };
  }

  const parsed = extractStrictJsonObject(
    aiResp.textOutput,
    workerAssistantAiRawSchema
  );
  if (!parsed.ok) {
    return {
      ok: false,
      status: 502,
      code: parsed.code,
      message: formatWorkerAiError(parsed.code, "assistant"),
    };
  }

  return {
    ok: true,
    data: {
      answer: parsed.data.answer,
      actionLinks: resolveSafeWorkerActions({
        rawTargets: parsed.data.action_targets,
        eligibleCaptureMilestoneIds: eligibleCaptureIds,
      }),
      missingInformationNote: parsed.data.missing_information_note,
      followUpQuestions: parsed.data.follow_up_questions,
      dailyRemaining: Math.max(0, cfg.dailyLimit - (dailyUsed + 1)),
      dailyLimit: cfg.dailyLimit,
    },
  };
}
