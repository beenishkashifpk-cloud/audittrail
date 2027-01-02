import "server-only";

import crypto from "node:crypto";
import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import { DEFAULT_AI_MODEL_ID, type AiModelId } from "@/lib/domain/ai-evidence";
import {
  computeWeeklyPeriodWindow,
  extractStrictJsonObject,
} from "@/lib/domain/ai-intelligence";
import {
  CLIENT_AI_PROMPT_VERSION,
  buildClientAssistantMessages,
  buildClientMilestoneUpdateMessages,
  buildClientProgressSummaryMessages,
  buildClientWeeklyUpdateMessages,
  clientAssistantAiRawSchema,
  clientMilestoneUpdateResultSchema,
  clientProgressSummaryResultSchema,
  clientWeeklyUpdateResultSchema,
  formatClientAiError,
  resolveSafeClientActions,
  type ClientAssistantPortfolioContext,
  type ClientAssistantResponsePayload,
  type ClientMilestoneUpdateAiResult,
  type ClientMilestoneUpdateResponse,
  type ClientProgressSummaryAiResult,
  type ClientProgressSummaryResponse,
  type ClientSafeMilestoneContext,
  type ClientSafeProjectSnapshot,
  type ClientWeeklyUpdateAiResult,
  type ClientWeeklyUpdateResponse,
  type ClientWeeklyUpdateSnapshot,
} from "@/lib/domain/client-ai";
import { formatClientPlural } from "@/lib/domain/client-labels";
import {
  calculateClientProjectProgress,
  toClientMilestoneStatus,
} from "@/lib/domain/client-portal";
import { sanitizeUserFacingDescription } from "@/lib/domain/display-text";
import type { MilestoneStatus } from "@/lib/domain/types";
import { getUserProjectMemberships } from "@/lib/server/auth";
import {
  AI_CLIENT_QUOTA_ENDPOINT,
  countTotalDailyAiCalls,
  getAiRuntimeConfig,
  invokeCloudflareAi,
  recordAiProviderCall,
  type CloudflareChatMessage,
} from "@/lib/server/cloudflare-ai";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();
const BACKUP_TEXT_MODEL_ID: AiModelId = "@cf/meta/llama-3.2-11b-vision-instruct";
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;
const AI_MAX_TOKENS = 850;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
  generatedAt: string;
}

const progressSummaryCache = new Map<
  string,
  CacheEntry<ClientProgressSummaryAiResult>
>();
const milestoneUpdateCache = new Map<
  string,
  CacheEntry<ClientMilestoneUpdateAiResult>
>();
const weeklyUpdateCache = new Map<
  string,
  CacheEntry<ClientWeeklyUpdateAiResult>
>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function getCachedEntry<T>(
  map: Map<string, CacheEntry<T>>,
  key: string
): CacheEntry<T> | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return null;
  }
  return hit;
}

function setCachedEntry<T>(
  map: Map<string, CacheEntry<T>>,
  key: string,
  value: T
): CacheEntry<T> {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  const entry: CacheEntry<T> = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value,
    generatedAt: new Date().toISOString(),
  };
  map.set(key, entry);
  return entry;
}

function buildDigest(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 24);
}

interface AuthorizedClientProjectData {
  allProjectIds: string[];
  targetProjectIds: string[];
  projects: Array<{
    id: string;
    name: string;
    code: string | null;
    description: string | null;
    status: string;
  }>;
  sites: Array<{
    id: string;
    projectId: string;
    name: string;
  }>;
  milestones: ClientSafeMilestoneContext[];
  approvedUpdates: Array<{
    submissionId: string;
    projectId: string;
    projectName: string;
    siteName: string;
    milestoneId: string;
    milestoneTitle: string;
    approvedAtIso: string;
    approvedDate: string;
  }>;
  delayCountByProject: Map<string, number>;
  delayVisibilityByProject: Map<string, boolean>;
}

/**
 * Loads ONLY client-authorized, privacy-filtered records across the caller's
 * Client/Manager project memberships.
 * Security invariants:
 * - Enforces membership role (`client` or `manager`) and cross-project IDOR checks.
 * - Routes reads through Client-safe DB RPCs (`get_project_sites`,
 *   `get_client_project_milestones`, `get_client_project_policies`,
 *   `get_client_approved_evidence_records`).
 * - Physically omits worker PII, private manager/worker notes, unapproved
 *   submissions, rejection reasons, GPS telemetry, duplicate flags, and storage paths.
 */
async function loadAuthorizedClientData(params: {
  actorId: string;
  requestedProjectId?: string | null;
}): Promise<
  | { ok: true; data: AuthorizedClientProjectData }
  | { ok: false; status: 400 | 403 | 500; code: string; message: string }
> {
  const { actorId, requestedProjectId } = params;
  if (requestedProjectId && !uuidSchema.safeParse(requestedProjectId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PROJECT_ID",
      message: "Invalid project identifier.",
    };
  }

  const memberships = await getUserProjectMemberships(actorId);
  const authorizedIds = Array.from(
    new Set(
      memberships
        .filter((m) => m.role === "client" || m.role === "manager")
        .map((m) => m.project_id)
    )
  );

  if (authorizedIds.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Your account does not hold Client portal access on any project.",
    };
  }

  if (requestedProjectId && !authorizedIds.includes(requestedProjectId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_PROJECT",
      message: "You are not authorized to access AI updates for that project.",
    };
  }

  const targetProjectIds = requestedProjectId
    ? [requestedProjectId]
    : authorizedIds;

  const supabase = await createServerSupabaseClient();
  const admin = createAdminSupabaseClient();

  const [
    projectsRes,
    siteRpcResults,
    milestoneRpcResults,
    policyRpcResults,
    evidenceRpcResults,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, code, description, status")
      .in("id", targetProjectIds)
      .order("created_at", { ascending: false }),
    Promise.all(
      targetProjectIds.map((pid) =>
        supabase.rpc("get_project_sites", { p_project_id: pid })
      )
    ),
    Promise.all(
      targetProjectIds.map((pid) =>
        supabase.rpc("get_client_project_milestones", { p_project_id: pid })
      )
    ),
    Promise.all(
      targetProjectIds.map((pid) =>
        supabase.rpc("get_client_project_policies", { p_project_id: pid })
      )
    ),
    Promise.all(
      targetProjectIds.map((pid) =>
        admin.rpc("get_client_approved_evidence_records", {
          p_project_id: pid,
          p_actor_id: actorId,
        })
      )
    ),
  ]);

  const loadErr =
    projectsRes.error ??
    siteRpcResults.find((r) => r.error)?.error ??
    milestoneRpcResults.find((r) => r.error)?.error ??
    policyRpcResults.find((r) => r.error)?.error ??
    evidenceRpcResults.find((r) => r.error)?.error;

  if (loadErr) {
    console.error("[client-ai:DATA_LOAD_FAILED]", loadErr);
    const { safeMessage } = sanitizeDatabaseError(
      loadErr,
      "Unable to load authorized project details right now."
    );
    return {
      ok: false,
      status: 500,
      code: "CLIENT_AI_LOAD_FAILED",
      message: safeMessage,
    };
  }

  const projects = (projectsRes.data ?? []).map((p) => ({
    id: String(p.id),
    name: String(p.name ?? "Project"),
    code: typeof p.code === "string" ? p.code : null,
    description: sanitizeUserFacingDescription(
      typeof p.description === "string" ? p.description : null
    ),
    status: String(p.status ?? "active"),
  }));
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const sites = siteRpcResults
    .flatMap((r) =>
      Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []
    )
    .map((s) => ({
      id: String(s.id),
      projectId: String(s.project_id),
      name: String(s.name ?? "Site"),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const siteById = new Map(sites.map((s) => [s.id, s]));

  const delayVisibilityByProject = new Map<string, boolean>();
  for (const r of policyRpcResults) {
    const rows = Array.isArray(r.data)
      ? (r.data as Array<Record<string, unknown>>)
      : [];
    for (const row of rows) {
      delayVisibilityByProject.set(
        String(row.project_id),
        Boolean(row.client_can_view_penalties)
      );
    }
  }

  const delayVisibleProjectIds = targetProjectIds.filter(
    (pid) => delayVisibilityByProject.get(pid) === true
  );

  const delayRowsByMilestone = new Map<
    string,
    { status: string; rainExemptDays: number }
  >();
  const delayCountByProject = new Map<string, number>();

  if (delayVisibleProjectIds.length > 0) {
    const penaltiesRes = await supabase
      .from("penalty_assessments")
      .select("project_id, milestone_id, status, rain_exempt_days")
      .in("project_id", delayVisibleProjectIds);

    if (!penaltiesRes.error) {
      for (const row of penaltiesRes.data ?? []) {
        const status = String(row.status ?? "disabled_unconfirmed");
        if (status === "disabled_unconfirmed") continue;
        const pid = String(row.project_id);
        const mid = String(row.milestone_id);
        delayCountByProject.set(pid, (delayCountByProject.get(pid) ?? 0) + 1);
        delayRowsByMilestone.set(mid, {
          status,
          rainExemptDays:
            typeof row.rain_exempt_days === "number" &&
            Number.isFinite(row.rain_exempt_days)
              ? Math.max(0, Math.floor(row.rain_exempt_days))
              : 0,
        });
      }
    }
  }

  const milestones: ClientSafeMilestoneContext[] = milestoneRpcResults
    .flatMap((r) =>
      Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []
    )
    .map((m) => {
      const id = String(m.id);
      const projectId = String(m.project_id);
      const siteId = String(m.site_id);
      const rawStatus = String(m.status ?? "pending") as MilestoneStatus;
      const clientStatus = toClientMilestoneStatus(rawStatus);
      const isApproved = clientStatus === "approved";
      const delayInfo = delayRowsByMilestone.get(id) ?? null;

      return {
        milestoneId: id,
        projectId,
        projectName: projectById.get(projectId)?.name ?? "Project",
        siteName: siteById.get(siteId)?.name ?? "Project site",
        title: String(m.title ?? "Project milestone"),
        description: sanitizeUserFacingDescription(
          typeof m.description === "string" ? m.description : null
        ),
        dueDate: String(m.due_at ?? "").slice(0, 10),
        status: clientStatus,
        statusLabel: isApproved ? ("Approved" as const) : ("In progress" as const),
        approvedAtDate:
          isApproved && typeof m.reviewed_at === "string"
            ? m.reviewed_at.slice(0, 10)
            : null,
        approvedSubmissionId:
          isApproved && typeof m.approved_submission_id === "string"
            ? m.approved_submission_id
            : null,
        hasConfirmedDelay: Boolean(delayInfo),
        delayNote: delayInfo
          ? delayInfo.rainExemptDays > 0
            ? `Schedule update recorded (${formatClientPlural(
                delayInfo.rainExemptDays,
                "weather-adjusted day"
              )} noted).`
            : "A confirmed schedule update is recorded for this milestone."
          : null,
      };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const approvedUpdates = evidenceRpcResults
    .flatMap((r) =>
      Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : []
    )
    .map((ev) => {
      const pid = String(ev.project_id);
      const approvedIso = String(ev.approved_at ?? ev.received_at ?? "");
      return {
        submissionId: String(ev.submission_id),
        projectId: pid,
        projectName: projectById.get(pid)?.name ?? "Project",
        siteName: String(ev.site_name ?? "Project site"),
        milestoneId: String(ev.milestone_id),
        milestoneTitle: String(ev.milestone_title ?? "Milestone"),
        approvedAtIso: approvedIso,
        approvedDate: approvedIso.slice(0, 10),
      };
    })
    .sort((a, b) => b.approvedAtIso.localeCompare(a.approvedAtIso));

  return {
    ok: true,
    data: {
      allProjectIds: authorizedIds,
      targetProjectIds,
      projects,
      sites,
      milestones,
      approvedUpdates,
      delayCountByProject,
      delayVisibilityByProject,
    },
  };
}

function buildClientProgressSnapshot(
  data: AuthorizedClientProjectData,
  requestedProjectId: string | null
): ClientSafeProjectSnapshot {
  const primaryProject = requestedProjectId
    ? data.projects.find((p) => p.id === requestedProjectId) ?? null
    : data.projects.length === 1
    ? data.projects[0] ?? null
    : null;

  const progress = calculateClientProjectProgress(
    data.milestones.map((m) => m.status as MilestoneStatus)
  );
  const completedTitles = data.milestones
    .filter((m) => m.status === "approved")
    .map((m) => m.title)
    .slice(0, 12);
  const openMilestones = data.milestones.filter((m) => m.status !== "approved");
  const currentOrNext = openMilestones[0] ?? null;

  const delayVisibilityEnabled = data.projects.some(
    (p) => data.delayVisibilityByProject.get(p.id) === true
  );
  const confirmedDelayCount = Array.from(data.delayCountByProject.values()).reduce(
    (sum, count) => sum + count,
    0
  );

  return {
    scopeType: primaryProject ? "single_project" : "portfolio",
    projectId: primaryProject?.id ?? null,
    projectName: primaryProject
      ? primaryProject.name
      : data.projects.length > 0
      ? `My Projects (${data.projects.length})`
      : "My Projects",
    projectCode: primaryProject?.code ?? null,
    projectStatus: primaryProject?.status ?? "active",
    projectDescription: primaryProject?.description ?? null,
    projectCount: data.projects.length,
    siteCount: data.sites.length,
    siteNames: data.sites.slice(0, 10).map((s) => s.name),
    totalMilestones: progress.totalMilestones,
    completedMilestones: progress.completedMilestones,
    pendingMilestones: progress.pendingMilestones,
    progressPercent:
      progress.totalMilestones > 0 ? progress.progressPercent : null,
    approvedPhotosCount: data.approvedUpdates.length,
    confirmedDelayCount,
    delayVisibilityEnabled,
    completedMilestoneTitles: completedTitles,
    currentOrNextMilestone: currentOrNext
      ? {
          title: currentOrNext.title,
          siteName: currentOrNext.siteName,
          dueDate: currentOrNext.dueDate,
          statusLabel: currentOrNext.statusLabel,
          description: currentOrNext.description,
        }
      : null,
    upcomingMilestones: openMilestones.slice(0, 8).map((m) => ({
      title: m.title,
      siteName: m.siteName,
      dueDate: m.dueDate,
      statusLabel: m.statusLabel,
    })),
    recentApprovedUpdates: data.approvedUpdates.slice(0, 6).map((u) => ({
      milestoneTitle: u.milestoneTitle,
      projectName: u.projectName,
      siteName: u.siteName,
      approvedDate: u.approvedDate,
      submissionId: u.submissionId,
    })),
  };
}

function buildClientWeeklySnapshot(
  data: AuthorizedClientProjectData,
  requestedProjectId: string | null,
  now = new Date()
): ClientWeeklyUpdateSnapshot {
  const window = computeWeeklyPeriodWindow(now);
  const startMs = new Date(window.periodStartIso).getTime();
  const endMs = new Date(window.periodEndIso).getTime();

  const inPeriod = (iso: string | null | undefined) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t >= startMs && t <= endMs;
  };

  const primaryProject = requestedProjectId
    ? data.projects.find((p) => p.id === requestedProjectId) ?? null
    : data.projects.length === 1
    ? data.projects[0] ?? null
    : null;

  const updatesInWeek = data.approvedUpdates.filter((u) =>
    inPeriod(u.approvedAtIso)
  );
  const completedThisWeekTitles = Array.from(
    new Set(
      data.milestones
        .filter(
          (m) =>
            m.status === "approved" &&
            (inPeriod(m.approvedAtDate ? `${m.approvedAtDate}T12:00:00Z` : null) ||
              updatesInWeek.some((u) => u.milestoneId === m.milestoneId))
        )
        .map((m) => m.title)
    )
  ).slice(0, 10);

  const progress = calculateClientProjectProgress(
    data.milestones.map((m) => m.status as MilestoneStatus)
  );
  const delayVisibilityEnabled = data.projects.some(
    (p) => data.delayVisibilityByProject.get(p.id) === true
  );
  const confirmedDelayCount = Array.from(data.delayCountByProject.values()).reduce(
    (sum, count) => sum + count,
    0
  );

  const hasAnyWeeklyActivity =
    completedThisWeekTitles.length > 0 || updatesInWeek.length > 0;

  return {
    projectId: primaryProject?.id ?? null,
    projectName: primaryProject
      ? primaryProject.name
      : data.projects.length > 0
      ? `My Projects (${data.projects.length})`
      : "My Projects",
    projectCode: primaryProject?.code ?? null,
    projectCount: data.projects.length,
    periodStartIso: window.periodStartIso,
    periodEndIso: window.periodEndIso,
    periodKey: window.periodKey,
    periodLabel: window.periodLabel,
    hasAnyWeeklyActivity,
    completedThisWeekCount: completedThisWeekTitles.length,
    completedThisWeekTitles,
    approvedPhotosThisWeekCount: updatesInWeek.length,
    totalCompletedMilestones: progress.completedMilestones,
    totalMilestones: progress.totalMilestones,
    pendingMilestonesCount: progress.pendingMilestones,
    progressPercent:
      progress.totalMilestones > 0 ? progress.progressPercent : null,
    confirmedDelayCount,
    delayVisibilityEnabled,
    recentPeriodUpdates: updatesInWeek.slice(0, 6).map((u) => ({
      milestoneTitle: u.milestoneTitle,
      projectName: u.projectName,
      siteName: u.siteName,
      approvedDate: u.approvedDate,
    })),
    upcomingMilestones: data.milestones
      .filter((m) => m.status !== "approved")
      .slice(0, 6)
      .map((m) => ({
        milestoneTitle: m.title,
        projectName: m.projectName,
        siteName: m.siteName,
        dueDate: m.dueDate,
        statusLabel: m.statusLabel,
      })),
  };
}

/**
 * Runs JSON-validated Cloudflare AI text generation with:
 * - Runtime feature + credential checks
 * - Process TTL caching & concurrent deduplication
 * - Fail-closed per-minute rate limiting + shared daily quota protection
 * - Backup model retry on transient or strict JSON parse failure
 */
async function executeClientAiJson<T>(params: {
  actorId: string;
  rateLimitEndpoint: string;
  maxPerMinute: number;
  dedupeKey: string;
  cacheMap?: Map<string, CacheEntry<T>>;
  cacheKey?: string;
  forceRegenerate?: boolean;
  schema: z.ZodType<T>;
  buildMessages: () => CloudflareChatMessage[];
}): Promise<
  | {
      ok: true;
      data: T;
      cached: boolean;
      generatedAt: string;
      dailyRemaining: number;
      dailyLimit: number;
    }
  | {
      ok: false;
      httpStatus: 429 | 502 | 503;
      code: string;
      message: string;
      dailyRemaining: number;
      dailyLimit: number;
    }
> {
  const runtime = getAiRuntimeConfig();
  const usedBefore = runtime.enabled && runtime.configured
    ? await countTotalDailyAiCalls()
    : 0;
  const remainingBefore = Math.max(0, runtime.dailyLimit - usedBefore);

  if (!runtime.enabled || !runtime.configured) {
    const code = !runtime.enabled ? "AI_DISABLED" : "AI_NOT_CONFIGURED";
    return {
      ok: false,
      httpStatus: 503,
      code,
      message: formatClientAiError(code),
      dailyRemaining: remainingBefore,
      dailyLimit: runtime.dailyLimit,
    };
  }

  if (params.cacheMap && params.cacheKey && !params.forceRegenerate) {
    const hit = getCachedEntry(params.cacheMap, params.cacheKey);
    if (hit) {
      return {
        ok: true,
        data: hit.value,
        cached: true,
        generatedAt: hit.generatedAt,
        dailyRemaining: remainingBefore,
        dailyLimit: runtime.dailyLimit,
      };
    }
  }

  const rl = await checkRateLimit({
    actorKey: params.actorId,
    endpoint: params.rateLimitEndpoint,
    windowSeconds: 60,
    limit: params.maxPerMinute,
    failClosed: true,
  });

  if (!rl.allowed) {
    const code = rl.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED";
    return {
      ok: false,
      httpStatus: rl.unavailable ? 503 : 429,
      code,
      message: formatClientAiError(code),
      dailyRemaining: remainingBefore,
      dailyLimit: runtime.dailyLimit,
    };
  }

  if (usedBefore >= runtime.dailyLimit) {
    return {
      ok: false,
      httpStatus: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatClientAiError("APP_DAILY_CAP_REACHED"),
      dailyRemaining: 0,
      dailyLimit: runtime.dailyLimit,
    };
  }

  const runWork = async () => {
    const messages = params.buildMessages();
    const invokeWithValidation = async (modelId: AiModelId) => {
      await recordAiProviderCall(params.actorId, AI_CLIENT_QUOTA_ENDPOINT);
      const res = await invokeCloudflareAi({
        accountId: runtime.accountId,
        apiToken: runtime.apiToken,
        modelId,
        messages,
        maxTokens: AI_MAX_TOKENS,
        temperature: 0.1,
      });

      if (!res.ok) {
        return {
          ok: false as const,
          code: res.errorCode ?? "PROVIDER_UNAVAILABLE",
        };
      }

      const parsed = extractStrictJsonObject(res.textOutput, params.schema);
      if (!parsed.ok) {
        return { ok: false as const, code: parsed.code };
      }

      return { ok: true as const, data: parsed.data };
    };

    let attempt = await invokeWithValidation(runtime.activeModelId);
    const shouldTryBackup =
      !attempt.ok &&
      runtime.activeModelId !== BACKUP_TEXT_MODEL_ID &&
      runtime.activeModelId === DEFAULT_AI_MODEL_ID &&
      attempt.code !== "PROVIDER_QUOTA_EXHAUSTED" &&
      attempt.code !== "PROVIDER_AUTH_ERROR";

    if (shouldTryBackup) {
      attempt = await invokeWithValidation(BACKUP_TEXT_MODEL_ID);
    }

    if (!attempt.ok) {
      return {
        ok: false as const,
        code: attempt.code,
        message: formatClientAiError(attempt.code),
      };
    }

    let entry: CacheEntry<T> | null = null;
    if (params.cacheMap && params.cacheKey) {
      entry = setCachedEntry(params.cacheMap, params.cacheKey, attempt.data);
    }
    return {
      ok: true as const,
      data: attempt.data,
      generatedAt: entry?.generatedAt ?? new Date().toISOString(),
    };
  };

  let pending = inFlightRequests.get(params.dedupeKey) as
    | Promise<{ ok: true; data: T; generatedAt: string } | { ok: false; code: string; message: string }>
    | undefined;
  if (!pending) {
    pending = runWork().finally(() => {
      inFlightRequests.delete(params.dedupeKey);
    });
    inFlightRequests.set(params.dedupeKey, pending);
  }

  const outcome = await pending;
  const usedAfter = await countTotalDailyAiCalls();
  const remainingAfter = Math.max(0, runtime.dailyLimit - usedAfter);

  if (!outcome.ok) {
    return {
      ok: false,
      httpStatus:
        outcome.code === "PROVIDER_QUOTA_EXHAUSTED" ? 429 : 502,
      code: outcome.code,
      message: outcome.message,
      dailyRemaining: remainingAfter,
      dailyLimit: runtime.dailyLimit,
    };
  }

  return {
    ok: true,
    data: outcome.data,
    cached: false,
    generatedAt: outcome.generatedAt,
    dailyRemaining: remainingAfter,
    dailyLimit: runtime.dailyLimit,
  };
}

/**
 * Feature A: Client AI Project Progress Summary.
 */
export async function runClientProjectProgressSummary(params: {
  actorId: string;
  projectId?: string | null;
  forceRegenerate?: boolean;
}): Promise<
  | { ok: true; data: ClientProgressSummaryResponse }
  | { ok: false; status: 400 | 403 | 429 | 500 | 503; code: string; message: string }
> {
  const loaded = await loadAuthorizedClientData({
    actorId: params.actorId,
    requestedProjectId: params.projectId ?? null,
  });
  if (!loaded.ok) return loaded;

  const snapshot = buildClientProgressSnapshot(
    loaded.data,
    params.projectId ?? null
  );
  const digest = buildDigest({
    scope: params.projectId ?? "portfolio",
    snapshot,
    promptVersion: CLIENT_AI_PROMPT_VERSION,
  });
  const cacheKey = `${params.actorId}:progress:${params.projectId ?? "all"}:${digest}`;

  const aiOutcome = await executeClientAiJson({
    actorId: params.actorId,
    rateLimitEndpoint: "client:ai:progress-summary",
    maxPerMinute: 12,
    dedupeKey: cacheKey,
    cacheMap: progressSummaryCache,
    cacheKey,
    forceRegenerate: params.forceRegenerate,
    schema: clientProgressSummaryResultSchema,
    buildMessages: () => buildClientProgressSummaryMessages(snapshot),
  });

  if (!aiOutcome.ok) {
    if (aiOutcome.httpStatus === 429 && aiOutcome.code === "RATE_LIMITED") {
      return {
        ok: false,
        status: 429,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    if (aiOutcome.httpStatus === 503 && aiOutcome.code === "RATE_LIMIT_UNAVAILABLE") {
      return {
        ok: false,
        status: 503,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    return {
      ok: true,
      data: {
        available: false,
        cached: false,
        unavailableReason: aiOutcome.message,
        snapshot,
        aiSummary: null,
        generatedAt: null,
        dailyRemaining: aiOutcome.dailyRemaining,
        dailyLimit: aiOutcome.dailyLimit,
      },
    };
  }

  return {
    ok: true,
    data: {
      available: true,
      cached: aiOutcome.cached,
      unavailableReason: null,
      snapshot,
      aiSummary: aiOutcome.data,
      generatedAt: aiOutcome.generatedAt,
      dailyRemaining: aiOutcome.dailyRemaining,
      dailyLimit: aiOutcome.dailyLimit,
    },
  };
}

/**
 * Feature B: Client AI Milestone Updates.
 */
export async function runClientMilestoneUpdate(params: {
  actorId: string;
  milestoneId: string;
  forceRegenerate?: boolean;
}): Promise<
  | { ok: true; data: ClientMilestoneUpdateResponse }
  | { ok: false; status: 400 | 403 | 404 | 429 | 500 | 503; code: string; message: string }
> {
  if (!uuidSchema.safeParse(params.milestoneId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_MILESTONE_ID",
      message: "Invalid milestone identifier.",
    };
  }

  const loaded = await loadAuthorizedClientData({
    actorId: params.actorId,
  });
  if (!loaded.ok) return loaded;

  const milestone = loaded.data.milestones.find(
    (m) => m.milestoneId === params.milestoneId
  );
  if (!milestone) {
    return {
      ok: false,
      status: 404,
      code: "MILESTONE_NOT_FOUND",
      message: "That milestone was not found on your authorized projects.",
    };
  }

  const digest = buildDigest({
    milestone,
    promptVersion: CLIENT_AI_PROMPT_VERSION,
  });
  const cacheKey = `${params.actorId}:milestone:${milestone.milestoneId}:${digest}`;

  const aiOutcome = await executeClientAiJson({
    actorId: params.actorId,
    rateLimitEndpoint: "client:ai:milestone-update",
    maxPerMinute: 15,
    dedupeKey: cacheKey,
    cacheMap: milestoneUpdateCache,
    cacheKey,
    forceRegenerate: params.forceRegenerate,
    schema: clientMilestoneUpdateResultSchema,
    buildMessages: () => buildClientMilestoneUpdateMessages(milestone),
  });

  if (!aiOutcome.ok) {
    if (aiOutcome.httpStatus === 429 && aiOutcome.code === "RATE_LIMITED") {
      return {
        ok: false,
        status: 429,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    if (aiOutcome.httpStatus === 503 && aiOutcome.code === "RATE_LIMIT_UNAVAILABLE") {
      return {
        ok: false,
        status: 503,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    return {
      ok: true,
      data: {
        available: false,
        cached: false,
        unavailableReason: aiOutcome.message,
        milestone,
        aiUpdate: null,
        generatedAt: null,
        dailyRemaining: aiOutcome.dailyRemaining,
        dailyLimit: aiOutcome.dailyLimit,
      },
    };
  }

  return {
    ok: true,
    data: {
      available: true,
      cached: aiOutcome.cached,
      unavailableReason: null,
      milestone,
      aiUpdate: aiOutcome.data,
      generatedAt: aiOutcome.generatedAt,
      dailyRemaining: aiOutcome.dailyRemaining,
      dailyLimit: aiOutcome.dailyLimit,
    },
  };
}

/**
 * Feature C: Client AI Project Assistant.
 */
export async function askClientProjectAssistant(params: {
  actorId: string;
  question: string;
  projectId?: string | null;
  milestoneId?: string | null;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<
  | { ok: true; data: ClientAssistantResponsePayload }
  | {
      ok: false;
      status: 400 | 403 | 404 | 429 | 500 | 502 | 503;
      code: string;
      message: string;
    }
> {
  const loaded = await loadAuthorizedClientData({
    actorId: params.actorId,
    requestedProjectId: params.projectId ?? null,
  });
  if (!loaded.ok) return loaded;

  let focusedMilestones = loaded.data.milestones;
  if (params.milestoneId) {
    if (!uuidSchema.safeParse(params.milestoneId).success) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_MILESTONE_ID",
        message: "Invalid milestone identifier.",
      };
    }
    const targetMilestone = loaded.data.milestones.find(
      (m) => m.milestoneId === params.milestoneId
    );
    if (!targetMilestone) {
      return {
        ok: false,
        status: 404,
        code: "MILESTONE_NOT_FOUND",
        message: "That milestone was not found on your authorized projects.",
      };
    }
    focusedMilestones = [targetMilestone];
  }

  const context: ClientAssistantPortfolioContext = {
    projects: loaded.data.projects.map((p) => {
      const pMilestones = loaded.data.milestones.filter(
        (m) => m.projectId === p.id
      );
      const prog = calculateClientProjectProgress(
        pMilestones.map((m) => m.status as MilestoneStatus)
      );
      const pEvidenceCount = loaded.data.approvedUpdates.filter(
        (u) => u.projectId === p.id
      ).length;
      return {
        projectId: p.id,
        projectName: p.name,
        projectCode: p.code,
        status: p.status,
        description: p.description,
        totalMilestones: prog.totalMilestones,
        completedMilestones: prog.completedMilestones,
        pendingMilestones: prog.pendingMilestones,
        progressPercent: prog.totalMilestones > 0 ? prog.progressPercent : null,
        approvedPhotosCount: pEvidenceCount,
        confirmedDelayCount: loaded.data.delayCountByProject.get(p.id) ?? 0,
        delayVisibilityEnabled:
          loaded.data.delayVisibilityByProject.get(p.id) === true,
      };
    }),
    milestones: focusedMilestones.slice(0, 20),
    recentApprovedUpdates: loaded.data.approvedUpdates.slice(0, 10).map((u) => ({
      submissionId: u.submissionId,
      projectId: u.projectId,
      projectName: u.projectName,
      siteName: u.siteName,
      milestoneTitle: u.milestoneTitle,
      approvedDate: u.approvedDate,
    })),
  };

  const normalizedQ = params.question.trim().toLowerCase();
  const dedupeKey = `${params.actorId}:assistant:${buildDigest({
    q: normalizedQ,
    pid: params.projectId ?? "all",
    mid: params.milestoneId ?? "none",
    hist: (params.history ?? []).slice(-2),
  })}`;

  const aiOutcome = await executeClientAiJson({
    actorId: params.actorId,
    rateLimitEndpoint: "client:ai:assistant",
    maxPerMinute: 12,
    dedupeKey,
    schema: clientAssistantAiRawSchema,
    buildMessages: () =>
      buildClientAssistantMessages({
        question: params.question,
        context,
        history: params.history ?? [],
      }),
  });

  if (!aiOutcome.ok) {
    return {
      ok: false,
      status: aiOutcome.httpStatus,
      code: aiOutcome.code,
      message: aiOutcome.message,
    };
  }

  const authorizedProjectIds = new Set(loaded.data.projects.map((p) => p.id));
  const authorizedSubmissionIds = new Set(
    loaded.data.approvedUpdates.map((u) => u.submissionId)
  );

  return {
    ok: true,
    data: {
      answer: aiOutcome.data.answer,
      actionLinks: resolveSafeClientActions({
        rawTargets: aiOutcome.data.action_targets,
        authorizedProjectIds,
        authorizedSubmissionIds,
      }),
      missingInformationNote: aiOutcome.data.missing_information_note,
      followUpQuestions: aiOutcome.data.follow_up_questions,
      dailyRemaining: aiOutcome.dailyRemaining,
      dailyLimit: aiOutcome.dailyLimit,
    },
  };
}

/**
 * Feature D: Client AI Weekly Project Updates.
 */
export async function runClientWeeklyProjectUpdate(params: {
  actorId: string;
  projectId?: string | null;
  forceRegenerate?: boolean;
}): Promise<
  | { ok: true; data: ClientWeeklyUpdateResponse }
  | { ok: false; status: 400 | 403 | 429 | 500 | 503; code: string; message: string }
> {
  const loaded = await loadAuthorizedClientData({
    actorId: params.actorId,
    requestedProjectId: params.projectId ?? null,
  });
  if (!loaded.ok) return loaded;

  const snapshot = buildClientWeeklySnapshot(
    loaded.data,
    params.projectId ?? null
  );
  const digest = buildDigest({
    scope: params.projectId ?? "portfolio",
    snapshot,
    promptVersion: CLIENT_AI_PROMPT_VERSION,
  });
  const cacheKey = `${params.actorId}:weekly:${params.projectId ?? "all"}:${snapshot.periodKey}:${digest}`;

  const aiOutcome = await executeClientAiJson({
    actorId: params.actorId,
    rateLimitEndpoint: "client:ai:weekly-update",
    maxPerMinute: 12,
    dedupeKey: cacheKey,
    cacheMap: weeklyUpdateCache,
    cacheKey,
    forceRegenerate: params.forceRegenerate,
    schema: clientWeeklyUpdateResultSchema,
    buildMessages: () => buildClientWeeklyUpdateMessages(snapshot),
  });

  if (!aiOutcome.ok) {
    if (aiOutcome.httpStatus === 429 && aiOutcome.code === "RATE_LIMITED") {
      return {
        ok: false,
        status: 429,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    if (aiOutcome.httpStatus === 503 && aiOutcome.code === "RATE_LIMIT_UNAVAILABLE") {
      return {
        ok: false,
        status: 503,
        code: aiOutcome.code,
        message: aiOutcome.message,
      };
    }
    return {
      ok: true,
      data: {
        available: false,
        cached: false,
        unavailableReason: aiOutcome.message,
        snapshot,
        aiWeekly: null,
        generatedAt: null,
        dailyRemaining: aiOutcome.dailyRemaining,
        dailyLimit: aiOutcome.dailyLimit,
      },
    };
  }

  return {
    ok: true,
    data: {
      available: true,
      cached: aiOutcome.cached,
      unavailableReason: null,
      snapshot,
      aiWeekly: aiOutcome.data,
      generatedAt: aiOutcome.generatedAt,
      dailyRemaining: aiOutcome.dailyRemaining,
      dailyLimit: aiOutcome.dailyLimit,
    },
  };
}
