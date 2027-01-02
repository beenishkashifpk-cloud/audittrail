import "server-only";

import crypto from "node:crypto";
import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import {
  AI_LEASE_SECONDS,
  AI_PROVIDER,
  estimateNeuronsForModel,
  type AiModelId,
} from "@/lib/domain/ai-evidence";
import {
  INTELLIGENCE_PROMPT_VERSION,
  assistantAiRawResultSchema,
  buildManagerAssistantMessages,
  buildProjectBriefMessages,
  buildWeeklyReportMessages,
  classifyDeadlinesCount,
  computeWeeklyPeriodWindow,
  extractStrictJsonObject,
  formatCustomerFriendlyAiError,
  projectBriefResultSchema,
  resolveSafeAssistantActions,
  resolveSafeReferencedProjects,
  weeklyReportResultSchema,
  type AssistantAnswerPayload,
  type DeterministicProjectSnapshot,
  type DeterministicWeeklySnapshot,
  type PortfolioAssistantContext,
  type ProjectBriefAiResult,
  type ProjectBriefResponsePayload,
  type WeeklyReportAiResult,
  type WeeklyReportResponsePayload,
} from "@/lib/domain/ai-intelligence";
import { classifyMilestoneDeadline, formatDeadlineStatusLabel } from "@/lib/domain/manager-dashboard";
import {
  formatMilestoneStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";
import { formatSubmissionCode } from "@/lib/domain/reviews";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type { DuplicateStatus, LocationStatus } from "@/lib/domain/types";
import { getUserProjectMemberships } from "@/lib/server/auth";
import {
  countTotalDailyAiCalls,
  getAiRuntimeConfig,
  invokeCloudflareAi,
  recordAssistantProviderCall,
} from "@/lib/server/cloudflare-ai";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();
const AI_TEXT_MAX_TOKENS = 900;

interface AuthorizedManagerScopeOk {
  ok: true;
  allManagerProjectIds: string[];
  targetProjectIds: string[];
  requestedProjectId: string | null;
}

type AuthorizedManagerScopeResult =
  | AuthorizedManagerScopeOk
  | { ok: false; status: 400 | 403; code: string; message: string };

async function resolveAuthorizedManagerScope(
  userId: string,
  requestedProjectId?: string | null
): Promise<AuthorizedManagerScopeResult> {
  if (requestedProjectId) {
    if (!uuidSchema.safeParse(requestedProjectId).success) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PROJECT_ID",
        message: "The selected project link is not valid.",
      };
    }
  }

  const memberships = await getUserProjectMemberships(userId);
  const allManagerProjectIds = memberships
    .filter((m) => m.role === "manager")
    .map((m) => m.project_id);

  if (requestedProjectId && !allManagerProjectIds.includes(requestedProjectId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "You are not authorized to access project intelligence for that project.",
    };
  }

  const targetProjectIds = requestedProjectId
    ? [requestedProjectId]
    : allManagerProjectIds;

  return {
    ok: true,
    allManagerProjectIds,
    targetProjectIds,
    requestedProjectId: requestedProjectId ?? null,
  };
}

interface RawProjectIntelligenceRows {
  projects: Array<{ id: string; name: string; code: string | null; status: string }>;
  sites: Array<{ id: string; project_id: string; name: string; timezone: string }>;
  milestones: Array<{
    id: string;
    project_id: string;
    site_id: string;
    title: string;
    due_at: string;
    status: string;
    reviewed_at: string | null;
    created_at: string;
  }>;
  submissions: Array<{
    id: string;
    project_id: string;
    milestone_id: string;
    received_at: string;
    location_status: string;
    duplicate_status: string;
    review_status: string;
  }>;
  history: Array<{
    id: string;
    project_id: string;
    milestone_id: string;
    old_status: string | null;
    new_status: string;
    created_at: string;
  }>;
  weatherRecords: Array<{
    id: string;
    site_id: string;
    local_date: string;
    rainfall_mm: number | null;
    data_source: string;
    fetch_status: string;
    fetched_at: string;
  }>;
  assessments: Array<{
    id: string;
    project_id: string;
    milestone_id: string;
    status: string;
    rain_exempt_days: number;
    manual_review_days: number;
    updated_at: string;
  }>;
  policies: Array<{
    project_id: string;
    penalty_enforcement_enabled: boolean;
  }>;
}

/**
 * Loads ONLY sanitized, minimum-necessary project data using the authenticated
 * Manager's RLS-scoped Supabase client. Zero worker PII, zero storage paths,
 * zero GPS coordinates, zero internal review notes.
 */
async function loadAuthorizedIntelligenceData(
  projectIds: string[]
): Promise<RawProjectIntelligenceRows> {
  if (projectIds.length === 0) {
    return {
      projects: [],
      sites: [],
      milestones: [],
      submissions: [],
      history: [],
      weatherRecords: [],
      assessments: [],
      policies: [],
    };
  }

  const supabase = await createServerSupabaseClient();
  const [
    projectsRes,
    sitesRes,
    milestonesRes,
    submissionsRes,
    historyRes,
    assessmentsRes,
    policiesRes,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, code, status")
      .in("id", projectIds)
      .order("created_at", { ascending: false }),
    supabase
      .from("sites")
      .select("id, project_id, name, timezone")
      .in("project_id", projectIds),
    supabase
      .from("milestones")
      .select("id, project_id, site_id, title, due_at, status, reviewed_at, created_at")
      .in("project_id", projectIds)
      .order("due_at", { ascending: true }),
    supabase
      .from("submissions")
      .select(
        "id, project_id, milestone_id, received_at, location_status, duplicate_status, review_status"
      )
      .in("project_id", projectIds)
      .order("received_at", { ascending: false })
      .limit(200),
    supabase
      .from("milestone_status_history")
      .select("id, project_id, milestone_id, old_status, new_status, created_at")
      .in("project_id", projectIds)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("penalty_assessments")
      .select(
        "id, project_id, milestone_id, status, rain_exempt_days, manual_review_days, updated_at"
      )
      .in("project_id", projectIds),
    supabase
      .from("project_policies")
      .select("project_id, penalty_enforcement_enabled")
      .in("project_id", projectIds),
  ]);

  const sitesList = (sitesRes.data ?? []) as RawProjectIntelligenceRows["sites"];
  const siteIds = sitesList.map((s) => s.id);
  const weatherRes =
    siteIds.length > 0
      ? await supabase
          .from("weather_records")
          .select("id, site_id, local_date, rainfall_mm, data_source, fetch_status, fetched_at")
          .in("site_id", siteIds)
          .order("local_date", { ascending: false })
          .limit(60)
      : { data: [] };

  return {
    projects: (projectsRes.data ?? []) as RawProjectIntelligenceRows["projects"],
    sites: sitesList,
    milestones: (milestonesRes.data ?? []) as RawProjectIntelligenceRows["milestones"],
    submissions: (submissionsRes.data ?? []) as RawProjectIntelligenceRows["submissions"],
    history: (historyRes.data ?? []) as RawProjectIntelligenceRows["history"],
    weatherRecords: (weatherRes.data ?? []) as RawProjectIntelligenceRows["weatherRecords"],
    assessments: (assessmentsRes.data ?? []) as RawProjectIntelligenceRows["assessments"],
    policies: (policiesRes.data ?? []) as RawProjectIntelligenceRows["policies"],
  };
}

function buildTransitionLabel(oldStatus: string | null, newStatus: string): string {
  switch (newStatus) {
    case "approved":
      return "Milestone approved";
    case "rejected":
      return "Retake requested";
    case "submitted":
      return "Photo submitted for review";
    case "pending":
      return oldStatus === null ? "Milestone added" : "Status updated";
    default:
      return "Milestone updated";
  }
}

export function computeProjectIntelligenceSnapshot(
  raw: RawProjectIntelligenceRows,
  requestedProjectId: string | null,
  now = new Date()
): DeterministicProjectSnapshot {
  const nowMs = now.getTime();
  const projectById = new Map(raw.projects.map((p) => [p.id, p]));
  const siteById = new Map(raw.sites.map((s) => [s.id, s]));
  const milestoneById = new Map(raw.milestones.map((m) => [m.id, m]));

  const primaryProject = requestedProjectId
    ? projectById.get(requestedProjectId) ?? raw.projects[0] ?? null
    : raw.projects.length === 1
    ? raw.projects[0]
    : null;

  const totalMilestones = raw.milestones.length;
  const completedMilestones = raw.milestones.filter(
    (m) => m.status === "approved"
  ).length;
  const submittedWaitingReview = raw.milestones.filter(
    (m) => m.status === "submitted"
  ).length;
  const rejectedRetakeNeeded = raw.milestones.filter(
    (m) => m.status === "rejected"
  ).length;
  const notYetSubmittedCount = raw.milestones.filter(
    (m) => m.status === "pending"
  ).length;
  const pendingMilestones = totalMilestones - completedMilestones;

  const { overdue, dueSoon, upcoming } = classifyDeadlinesCount(
    raw.milestones,
    nowMs
  );

  const pendingSubmissionsRaw = raw.submissions.filter(
    (s) => s.review_status === "pending_review"
  );
  let flaggedCheckSubmissions = 0;
  for (const s of raw.submissions) {
    const sys = deriveSystemVerificationStatus({
      locationStatus: s.location_status as LocationStatus,
      duplicateStatus: s.duplicate_status as DuplicateStatus,
    });
    if (sys !== "passed") flaggedCheckSubmissions += 1;
  }

  let maxRainfallMm: number | null = null;
  let latestRainDate: string | null = null;
  for (const w of raw.weatherRecords) {
    if (typeof w.rainfall_mm === "number" && Number.isFinite(w.rainfall_mm)) {
      if (maxRainfallMm === null || w.rainfall_mm > maxRainfallMm) {
        maxRainfallMm = Number(w.rainfall_mm.toFixed(1));
        latestRainDate = w.local_date;
      }
    }
  }

  const rainExemptDays = raw.assessments.reduce(
    (sum, a) => sum + (typeof a.rain_exempt_days === "number" ? a.rain_exempt_days : 0),
    0
  );
  const manualReviewWeatherDays = raw.assessments.reduce(
    (sum, a) => sum + (typeof a.manual_review_days === "number" ? a.manual_review_days : 0),
    0
  );
  const weatherEvaluatedRecords =
    raw.weatherRecords.length + raw.assessments.length;

  return {
    scopeType: requestedProjectId ? "single_project" : "portfolio",
    projectId: requestedProjectId,
    projectName: primaryProject
      ? primaryProject.name
      : raw.projects.length > 0
      ? `All Assigned Projects (${raw.projects.length})`
      : "No assigned projects",
    projectCode: primaryProject?.code ?? null,
    projectStatus: primaryProject?.status ?? (raw.projects.length > 0 ? "active" : "none"),
    projectCount: raw.projects.length,
    siteCount: raw.sites.length,
    siteNames: raw.sites.slice(0, 12).map((s) => s.name),
    totalMilestones,
    completedMilestones,
    pendingMilestones,
    submittedWaitingReview,
    notYetSubmittedCount,
    rejectedRetakeNeeded,
    overdueMilestones: overdue,
    dueSoonMilestones: dueSoon,
    upcomingMilestones: upcoming,
    completionPercent:
      totalMilestones > 0
        ? Math.round((completedMilestones / totalMilestones) * 100)
        : null,
    totalSubmissions: raw.submissions.length,
    pendingReviewSubmissions: pendingSubmissionsRaw.length,
    approvedSubmissions: raw.submissions.filter(
      (s) => s.review_status === "approved"
    ).length,
    rejectedSubmissions: raw.submissions.filter(
      (s) => s.review_status === "rejected"
    ).length,
    flaggedCheckSubmissions,
    hasWeatherData: weatherEvaluatedRecords > 0,
    lateFeeEnabledProjects: raw.policies.filter(
      (p) => p.penalty_enforcement_enabled === true
    ).length,
    weatherEvaluatedRecords,
    rainExemptDays,
    manualReviewWeatherDays,
    verifiedWeatherDaysCount: raw.weatherRecords.filter(
      (w) => w.fetch_status === "success"
    ).length,
    maxRainfallMm,
    latestRainDate,
    openMilestones: raw.milestones
      .filter((m) => m.status !== "approved")
      .slice(0, 10)
      .map((m) => {
        const cls = classifyMilestoneDeadline(m.due_at, nowMs);
        return {
          title: m.title,
          siteName: siteById.get(m.site_id)?.name ?? "Project site",
          dueDate: m.due_at.slice(0, 10),
          deadlineStatus: cls ?? "unknown",
          statusLabel: formatMilestoneStatusLabel(m.status),
        };
      }),
    pendingSubmissions: pendingSubmissionsRaw.slice(0, 8).map((s) => ({
      shortCode: formatSubmissionCode(s.id),
      projectName: projectById.get(s.project_id)?.name ?? "Project",
      milestoneTitle: milestoneById.get(s.milestone_id)?.title ?? "Milestone",
      siteName:
        siteById.get(milestoneById.get(s.milestone_id)?.site_id ?? "")?.name ??
        "Project site",
      receivedDate: s.received_at.slice(0, 10),
      hasLocationWarning:
        s.location_status !== "inside" && s.location_status !== "borderline",
      hasRepeatPhotoWarning: s.duplicate_status !== "none",
    })),
    recentChanges: raw.history.slice(0, 8).map((h) => ({
      milestoneTitle: milestoneById.get(h.milestone_id)?.title ?? "Milestone",
      projectName: projectById.get(h.project_id)?.name ?? "Project",
      transitionLabel: buildTransitionLabel(h.old_status, h.new_status),
      occurredDate: h.created_at.slice(0, 10),
    })),
  };
}

export function computeWeeklyIntelligenceSnapshot(
  raw: RawProjectIntelligenceRows,
  requestedProjectId: string | null,
  now = new Date()
): DeterministicWeeklySnapshot {
  const window = computeWeeklyPeriodWindow(now);
  const startMs = new Date(window.periodStartIso).getTime();
  const endMs = new Date(window.periodEndIso).getTime();
  const nowMs = now.getTime();

  const projectById = new Map(raw.projects.map((p) => [p.id, p]));
  const milestoneById = new Map(raw.milestones.map((m) => [m.id, m]));
  const primaryProject = requestedProjectId
    ? projectById.get(requestedProjectId) ?? null
    : raw.projects.length === 1
    ? raw.projects[0]
    : null;

  const inWeek = (iso: string | null | undefined) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t >= startMs && t <= endMs;
  };

  const historyInWeek = raw.history.filter((h) => inWeek(h.created_at));
  const completedIdsFromHistory = new Set(
    historyInWeek
      .filter((h) => h.new_status === "approved")
      .map((h) => h.milestone_id)
  );
  const completedThisWeekMilestones = raw.milestones.filter(
    (m) =>
      m.status === "approved" &&
      (inWeek(m.reviewed_at) || completedIdsFromHistory.has(m.id))
  );

  const submissionsInWeek = raw.submissions.filter((s) => inWeek(s.received_at));
  const retakesRequestedInWeek = historyInWeek.filter(
    (h) => h.new_status === "rejected"
  );
  const weatherInWeek = raw.weatherRecords.filter((w) => inWeek(w.fetched_at));
  const assessmentsInWeek = raw.assessments.filter((a) => inWeek(a.updated_at));

  const overdueList = raw.milestones.filter(
    (m) =>
      m.status !== "approved" &&
      classifyMilestoneDeadline(m.due_at, nowMs) === "overdue"
  );
  const awaitingReviewSubmissions = raw.submissions.filter(
    (s) => s.review_status === "pending_review"
  );

  let flaggedChecksThisWeekCount = 0;
  for (const s of submissionsInWeek) {
    const sys = deriveSystemVerificationStatus({
      locationStatus: s.location_status as LocationStatus,
      duplicateStatus: s.duplicate_status as DuplicateStatus,
    });
    if (sys !== "passed") flaggedChecksThisWeekCount += 1;
  }

  const importantChanges: string[] = [];
  for (const h of historyInWeek.slice(0, 6)) {
    const title = milestoneById.get(h.milestone_id)?.title ?? "Milestone";
    const projName = projectById.get(h.project_id)?.name ?? "Project";
    importantChanges.push(
      `${projName}: ${title} — ${buildTransitionLabel(h.old_status, h.new_status)} (${h.created_at.slice(0, 10)})`
    );
  }
  if (weatherInWeek.length > 0 || assessmentsInWeek.length > 0) {
    importantChanges.push(
      `${pluralize(
        weatherInWeek.length + assessmentsInWeek.length,
        "weather check"
      )} recorded or updated this week.`
    );
  }

  const issuesRequiringAttention: DeterministicWeeklySnapshot["issuesRequiringAttention"] = [];
  if (overdueList.length > 0) {
    issuesRequiringAttention.push({
      title: `${pluralize(overdueList.length, "overdue milestone")}`,
      detail: `${overdueList
        .slice(0, 3)
        .map((m) => m.title)
        .join(", ")} passed the scheduled due date.`,
      priority: "high",
    });
  }
  if (awaitingReviewSubmissions.length > 0) {
    issuesRequiringAttention.push({
      title: `${pluralize(awaitingReviewSubmissions.length, "submission")} waiting for review`,
      detail: "Open Evidence Review to check and decide pending site photos.",
      priority: "high",
    });
  }
  if (flaggedChecksThisWeekCount > 0) {
    issuesRequiringAttention.push({
      title: `${pluralize(flaggedChecksThisWeekCount, "recent check warning")}`,
      detail: "Automated location or repeat-photo warnings require Manager review.",
      priority: "medium",
    });
  }
  const manualWeather = raw.assessments.reduce(
    (s, a) => s + (typeof a.manual_review_days === "number" ? a.manual_review_days : 0),
    0
  );
  if (manualWeather > 0) {
    issuesRequiringAttention.push({
      title: `${pluralize(manualWeather, "weather day")} awaiting confirmation`,
      detail: "Check Delays & Weather to review open rainfall observations.",
      priority: "medium",
    });
  }

  const completedTotal = raw.milestones.filter(
    (m) => m.status === "approved"
  ).length;
  const pendingTotal = raw.milestones.length - completedTotal;
  const rainExemptDays = raw.assessments.reduce(
    (s, a) => s + (typeof a.rain_exempt_days === "number" ? a.rain_exempt_days : 0),
    0
  );

  const hasAnyWeeklyRecords =
    completedThisWeekMilestones.length > 0 ||
    submissionsInWeek.length > 0 ||
    historyInWeek.length > 0 ||
    weatherInWeek.length > 0 ||
    assessmentsInWeek.length > 0;

  return {
    projectId: requestedProjectId,
    projectName: primaryProject
      ? primaryProject.name
      : raw.projects.length > 0
      ? `All Assigned Projects (${raw.projects.length})`
      : "No assigned projects",
    projectCode: primaryProject?.code ?? null,
    projectCount: raw.projects.length,
    periodKey: window.periodKey,
    periodStartIso: window.periodStartIso,
    periodEndIso: window.periodEndIso,
    periodLabel: window.periodLabel,
    hasAnyWeeklyRecords,
    completedThisWeekCount: completedThisWeekMilestones.length,
    completedThisWeekTitles: completedThisWeekMilestones
      .slice(0, 8)
      .map((m) => m.title),
    milestonesCompletedTotal: completedTotal,
    totalMilestones: raw.milestones.length,
    pendingMilestonesCount: pendingTotal,
    overdueMilestonesCount: overdueList.length,
    submissionsReceivedThisWeekCount: submissionsInWeek.length,
    submissionsAwaitingReviewCount: awaitingReviewSubmissions.length,
    retakesRequestedThisWeekCount: retakesRequestedInWeek.length,
    flaggedChecksThisWeekCount,
    weatherUpdatesThisWeekCount: weatherInWeek.length + assessmentsInWeek.length,
    rainExemptDays,
    importantChanges,
    issuesRequiringAttention,
    milestoneSummaryRows: raw.milestones.slice(0, 14).map((m) => {
      const cls =
        m.status === "approved" ? null : classifyMilestoneDeadline(m.due_at, nowMs);
      return {
        title: m.title,
        projectName: projectById.get(m.project_id)?.name ?? "Project",
        dueDate: m.due_at.slice(0, 10),
        statusLabel: formatMilestoneStatusLabel(m.status),
        deadlineLabel:
          m.status === "approved"
            ? "Completed"
            : cls
            ? formatDeadlineStatusLabel(cls)
            : "Scheduled",
      };
    }),
  };
}

function buildPortfolioAssistantContext(
  raw: RawProjectIntelligenceRows,
  now = new Date()
): PortfolioAssistantContext {
  const nowMs = now.getTime();
  const projectById = new Map(raw.projects.map((p) => [p.id, p]));
  const siteById = new Map(raw.sites.map((s) => [s.id, s]));
  const milestoneById = new Map(raw.milestones.map((m) => [m.id, m]));

  const projects = raw.projects.map((p) => {
    const pm = raw.milestones.filter((m) => m.project_id === p.id);
    const completed = pm.filter((m) => m.status === "approved").length;
    const { overdue, dueSoon } = classifyDeadlinesCount(pm, nowMs);
    const pendingSubs = raw.submissions.filter(
      (s) => s.project_id === p.id && s.review_status === "pending_review"
    ).length;
    return {
      projectId: p.id,
      projectName: p.name,
      projectCode: p.code,
      status: p.status,
      totalMilestones: pm.length,
      completedMilestones: completed,
      pendingMilestones: pm.length - completed,
      overdueMilestones: overdue,
      dueSoonMilestones: dueSoon,
      pendingReviewSubmissions: pendingSubs,
      completionPercent:
        pm.length > 0 ? Math.round((completed / pm.length) * 100) : null,
    };
  });

  const overdueMilestonesList = raw.milestones
    .filter(
      (m) =>
        m.status !== "approved" &&
        classifyMilestoneDeadline(m.due_at, nowMs) === "overdue"
    )
    .slice(0, 12)
    .map((m) => ({
      projectId: m.project_id,
      projectName: projectById.get(m.project_id)?.name ?? "Project",
      milestoneTitle: m.title,
      siteName: siteById.get(m.site_id)?.name ?? "Project site",
      dueDate: m.due_at.slice(0, 10),
      statusLabel: formatMilestoneStatusLabel(m.status),
    }));

  const pendingSubmissionsList = raw.submissions
    .filter((s) => s.review_status === "pending_review")
    .slice(0, 12)
    .map((s) => {
      const m = milestoneById.get(s.milestone_id);
      return {
        shortCode: formatSubmissionCode(s.id),
        projectId: s.project_id,
        projectName: projectById.get(s.project_id)?.name ?? "Project",
        milestoneTitle: m?.title ?? "Milestone",
        siteName: siteById.get(m?.site_id ?? "")?.name ?? "Project site",
        receivedDate: s.received_at.slice(0, 10),
        hasLocationWarning:
          s.location_status !== "inside" && s.location_status !== "borderline",
        hasRepeatPhotoWarning: s.duplicate_status !== "none",
      };
    });

  const recentChanges = raw.history.slice(0, 10).map((h) => ({
    milestoneTitle: milestoneById.get(h.milestone_id)?.title ?? "Milestone",
    projectName: projectById.get(h.project_id)?.name ?? "Project",
    transitionLabel: buildTransitionLabel(h.old_status, h.new_status),
    occurredDate: h.created_at.slice(0, 10),
  }));

  return {
    projects,
    overdueMilestonesList,
    pendingSubmissionsList,
    weatherAttentionSummary: {
      hasWeatherData: raw.weatherRecords.length + raw.assessments.length > 0,
      evaluatedRecords: raw.weatherRecords.length + raw.assessments.length,
      rainExemptDays: raw.assessments.reduce(
        (s, a) => s + (typeof a.rain_exempt_days === "number" ? a.rain_exempt_days : 0),
        0
      ),
      awaitingReviewWeatherDays: raw.assessments.filter(
        (a) => a.status === "manual_review_required"
      ).length,
    },
    recentChanges,
  };
}

function buildSnapshotFingerprint(params: {
  reportType: "project_brief" | "weekly_report";
  periodKey: string;
  snapshot: unknown;
  modelId: AiModelId;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        reportType: params.reportType,
        periodKey: params.periodKey,
        snapshot: params.snapshot,
        modelId: params.modelId,
        promptVersion: INTELLIGENCE_PROMPT_VERSION,
      })
    )
    .digest("hex");
}

async function readCachedReport<T>(params: {
  projectId: string | null;
  reportType: "project_brief" | "weekly_report";
  periodKey: string;
  inputSha256: string;
  schema: z.ZodType<T>;
}): Promise<{
  tableAvailable: boolean;
  cachedResult: T | null;
  generatedAt: string | null;
}> {
  if (!params.projectId) {
    return { tableAvailable: true, cachedResult: null, generatedAt: null };
  }
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("ai_intelligence_reports")
      .select("result, completed_at")
      .eq("project_id", params.projectId)
      .eq("report_type", params.reportType)
      .eq("period_key", params.periodKey)
      .eq("input_sha256", params.inputSha256)
      .eq("status", "completed")
      .order("run_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      const { isMissingObject } = sanitizeDatabaseError(error, "");
      if (isMissingObject) {
        return { tableAvailable: false, cachedResult: null, generatedAt: null };
      }
      return { tableAvailable: true, cachedResult: null, generatedAt: null };
    }

    if (!data || !data.result) {
      return { tableAvailable: true, cachedResult: null, generatedAt: null };
    }

    const parsed = params.schema.safeParse(data.result);
    if (!parsed.success) {
      return { tableAvailable: true, cachedResult: null, generatedAt: null };
    }
    return {
      tableAvailable: true,
      cachedResult: parsed.data,
      generatedAt: typeof data.completed_at === "string" ? data.completed_at : null,
    };
  } catch {
    return { tableAvailable: false, cachedResult: null, generatedAt: null };
  }
}

async function persistReportWithClaim<T>(params: {
  actorId: string;
  projectId: string | null;
  reportType: "project_brief" | "weekly_report";
  periodKey: string;
  periodStartIso: string | null;
  periodEndIso: string | null;
  modelId: AiModelId;
  inputSha256: string;
  snapshot: unknown;
  executeCall: () => Promise<{
    parsedOk: boolean;
    errorCode: string | null;
    httpStatus: number;
    data: T | null;
    inputTokens: number | null;
    outputTokens: number | null;
    reasoningTokens: number | null;
    measuredNeurons: number | null;
    latencyMs: number;
  }>;
}): Promise<{
  ok: true;
  persisted: boolean;
  data: T;
  generatedAt: string;
} | {
  ok: false;
  status: number;
  code: string;
  message: string;
}> {
  const admin = createAdminSupabaseClient();
  let analysisId: string | null = null;
  let tableAvailable = Boolean(params.projectId);

  if (params.projectId) {
    // Expire any stale processing lease
    const { error: cleanErr } = await admin
      .from("ai_intelligence_reports")
      .update({
        status: "failed",
        error_code: "LEASE_EXPIRED",
        completed_at: new Date().toISOString(),
      })
      .eq("project_id", params.projectId)
      .eq("report_type", params.reportType)
      .eq("period_key", params.periodKey)
      .eq("status", "processing")
      .lt("lease_expires_at", new Date().toISOString());

    if (cleanErr) {
      const { isMissingObject } = sanitizeDatabaseError(cleanErr, "");
      if (isMissingObject) tableAvailable = false;
    }
  }

  if (params.projectId && tableAvailable) {
    const { data: priorRows } = await admin
      .from("ai_intelligence_reports")
      .select("run_number")
      .eq("project_id", params.projectId)
      .eq("report_type", params.reportType)
      .eq("period_key", params.periodKey)
      .order("run_number", { ascending: false })
      .limit(1);

    const nextRun =
      priorRows && priorRows[0] ? Number(priorRows[0].run_number) + 1 : 1;

    const { data: claimed, error: claimErr } = await admin
      .from("ai_intelligence_reports")
      .insert({
        project_id: params.projectId,
        requested_by: params.actorId,
        report_type: params.reportType,
        period_key: params.periodKey,
        period_start: params.periodStartIso,
        period_end: params.periodEndIso,
        run_number: nextRun,
        is_current: false,
        provider: AI_PROVIDER,
        model_id: params.modelId,
        prompt_version: INTELLIGENCE_PROMPT_VERSION,
        input_sha256: params.inputSha256,
        deterministic_snapshot: params.snapshot,
        status: "processing",
        lease_expires_at: new Date(
          Date.now() + AI_LEASE_SECONDS * 1000
        ).toISOString(),
        started_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (claimErr) {
      if (claimErr.code === "23505") {
        return {
          ok: false,
          status: 409,
          code: "ANALYSIS_IN_PROGRESS",
          message: "A summary is already being prepared right now. Please wait a moment.",
        };
      }
      const { isMissingObject } = sanitizeDatabaseError(claimErr, "");
      if (isMissingObject) {
        tableAvailable = false;
      }
    } else if (claimed?.id) {
      analysisId = String(claimed.id);
    }
  }

  const outcome = await params.executeCall();
  const estNeurons = estimateNeuronsForModel({
    modelId: params.modelId,
    inputTokens: outcome.inputTokens,
    outputTokens: outcome.outputTokens,
  });

  if (!outcome.parsedOk || !outcome.data) {
    if (analysisId) {
      const failStatus =
        outcome.errorCode === "PROVIDER_QUOTA_EXHAUSTED"
          ? "quota_limited"
          : "failed";
      await admin
        .from("ai_intelligence_reports")
        .update({
          status: failStatus,
          error_code: outcome.errorCode ?? "PROVIDER_UNAVAILABLE",
          input_tokens: outcome.inputTokens,
          output_tokens: outcome.outputTokens,
          reasoning_tokens: outcome.reasoningTokens,
          measured_neurons: outcome.measuredNeurons,
          estimated_neurons: estNeurons,
          latency_ms: outcome.latencyMs,
          lease_expires_at: null,
          completed_at: new Date().toISOString(),
        })
        .eq("id", analysisId);
    }

    return {
      ok: false,
      status: outcome.httpStatus,
      code: outcome.errorCode ?? "PROVIDER_UNAVAILABLE",
      message: formatCustomerFriendlyAiError(outcome.errorCode),
    };
  }

  const completedIso = new Date().toISOString();
  let persisted = false;

  if (analysisId && params.projectId) {
    await admin
      .from("ai_intelligence_reports")
      .update({ is_current: false })
      .eq("project_id", params.projectId)
      .eq("report_type", params.reportType)
      .eq("period_key", params.periodKey)
      .eq("is_current", true);

    const { error: saveErr } = await admin
      .from("ai_intelligence_reports")
      .update({
        status: "completed",
        is_current: true,
        result: outcome.data,
        error_code: null,
        input_tokens: outcome.inputTokens,
        output_tokens: outcome.outputTokens,
        reasoning_tokens: outcome.reasoningTokens,
        measured_neurons: outcome.measuredNeurons,
        estimated_neurons: estNeurons,
        latency_ms: outcome.latencyMs,
        lease_expires_at: null,
        completed_at: completedIso,
      })
      .eq("id", analysisId);

    persisted = !saveErr;
  }

  return {
    ok: true,
    persisted,
    data: outcome.data,
    generatedAt: completedIso,
  };
}

export async function getProjectIntelligenceBrief(params: {
  userId: string;
  projectId?: string | null;
}): Promise<
  | { ok: true; data: ProjectBriefResponsePayload }
  | { ok: false; status: 400 | 403; code: string; message: string }
> {
  const scope = await resolveAuthorizedManagerScope(
    params.userId,
    params.projectId
  );
  if (!scope.ok) return scope;

  const cfg = getAiRuntimeConfig();
  const [raw, dailyUsed] = await Promise.all([
    loadAuthorizedIntelligenceData(scope.targetProjectIds),
    cfg.enabled && cfg.configured ? countTotalDailyAiCalls() : Promise.resolve(0),
  ]);

  const snapshot = computeProjectIntelligenceSnapshot(raw, scope.requestedProjectId);
  const cacheProjectId =
    scope.requestedProjectId ??
    (scope.targetProjectIds.length === 1 ? scope.targetProjectIds[0] : null);

  const fp = buildSnapshotFingerprint({
    reportType: "project_brief",
    periodKey: "current",
    snapshot,
    modelId: cfg.activeModelId,
  });

  const cached =
    cfg.enabled && cfg.configured && cacheProjectId
      ? await readCachedReport({
          projectId: cacheProjectId,
          reportType: "project_brief",
          periodKey: "current",
          inputSha256: fp,
          schema: projectBriefResultSchema,
        })
      : { tableAvailable: true, cachedResult: null, generatedAt: null };

  return {
    ok: true,
    data: {
      configured: cfg.configured,
      enabled: cfg.enabled,
      persisted: Boolean(cached.cachedResult && cached.tableAvailable),
      cached: Boolean(cached.cachedResult),
      dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
      dailyLimit: cfg.dailyLimit,
      unavailableReason:
        !cfg.enabled || !cfg.configured
          ? formatCustomerFriendlyAiError("AI_NOT_CONFIGURED")
          : null,
      snapshot,
      aiSummary: cached.cachedResult,
      generatedAt: cached.generatedAt,
    },
  };
}

export async function generateProjectIntelligenceBrief(params: {
  actorId: string;
  projectId?: string | null;
  forceRegenerate?: boolean;
}): Promise<
  | { ok: true; status: number; data: ProjectBriefResponsePayload }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      snapshot?: DeterministicProjectSnapshot;
    }
> {
  const scope = await resolveAuthorizedManagerScope(
    params.actorId,
    params.projectId
  );
  if (!scope.ok) return scope;

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatCustomerFriendlyAiError("AI_NOT_CONFIGURED"),
    };
  }

  const rate = await checkRateLimit({
    actorKey: params.actorId,
    endpoint: "POST:/api/manager/ai-intelligence/brief",
    limit: 15,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatCustomerFriendlyAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED"
      ),
    };
  }

  const raw = await loadAuthorizedIntelligenceData(scope.targetProjectIds);
  const snapshot = computeProjectIntelligenceSnapshot(raw, scope.requestedProjectId);

  // Never manufacture fake progress or burn quota when zero milestones exist
  if (snapshot.projectCount === 0 || snapshot.totalMilestones === 0) {
    const dailyUsed = await countTotalDailyAiCalls();
    const insufficientSummary: ProjectBriefAiResult = {
      headline: "Not enough project information is available yet.",
      overall_progress_summary:
        snapshot.projectCount === 0
          ? "No projects are assigned to your account yet. Create a project to start tracking work."
          : `Not enough information is available yet for ${snapshot.projectName}. Add milestones and site details to track progress.`,
      milestone_and_backlog_summary:
        snapshot.totalSubmissions > 0
          ? `${pluralize(snapshot.totalSubmissions, "submission")} recorded, with no milestones configured yet.`
          : "No milestones or submissions have been recorded yet.",
      weather_and_delay_summary: snapshot.hasWeatherData
        ? `${pluralize(snapshot.weatherEvaluatedRecords, "weather check")} saved on record.`
        : "Not enough information is available yet.",
      attention_items: [],
      recommended_next_steps: [
        snapshot.projectCount === 0
          ? "Create a new project from your dashboard."
          : "Open the project workspace and add milestones with target dates.",
      ],
      insufficient_data: true,
    };

    return {
      ok: true,
      status: 200,
      data: {
        configured: cfg.configured,
        enabled: cfg.enabled,
        persisted: false,
        cached: false,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
        unavailableReason: null,
        snapshot,
        aiSummary: insufficientSummary,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  const fp = buildSnapshotFingerprint({
    reportType: "project_brief",
    periodKey: "current",
    snapshot,
    modelId: cfg.activeModelId,
  });

  const cacheProjectId =
    scope.requestedProjectId ??
    (scope.targetProjectIds.length === 1 ? scope.targetProjectIds[0] : null);

  if (!params.forceRegenerate && cacheProjectId) {
    const cached = await readCachedReport({
      projectId: cacheProjectId,
      reportType: "project_brief",
      periodKey: "current",
      inputSha256: fp,
      schema: projectBriefResultSchema,
    });
    if (cached.cachedResult) {
      const dailyUsed = await countTotalDailyAiCalls();
      return {
        ok: true,
        status: 200,
        data: {
          configured: cfg.configured,
          enabled: cfg.enabled,
          persisted: true,
          cached: true,
          dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
          dailyLimit: cfg.dailyLimit,
          unavailableReason: null,
          snapshot,
          aiSummary: cached.cachedResult,
          generatedAt: cached.generatedAt,
        },
      };
    }
  }

  const dailyUsed = await countTotalDailyAiCalls();
  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatCustomerFriendlyAiError("APP_DAILY_CAP_REACHED"),
      snapshot,
    };
  }

  const persistedRun = await persistReportWithClaim<ProjectBriefAiResult>({
    actorId: params.actorId,
    projectId: cacheProjectId,
    reportType: "project_brief",
    periodKey: "current",
    periodStartIso: null,
    periodEndIso: null,
    modelId: cfg.activeModelId,
    inputSha256: fp,
    snapshot,
    executeCall: async () => {
      const messages = buildProjectBriefMessages(snapshot);
      const aiResp = await invokeCloudflareAi({
        accountId: cfg.accountId,
        apiToken: cfg.apiToken,
        modelId: cfg.activeModelId,
        messages,
        maxTokens: AI_TEXT_MAX_TOKENS,
      });
      if (!aiResp.ok) {
        return {
          parsedOk: false,
          errorCode: aiResp.errorCode,
          httpStatus: aiResp.httpStatus,
          data: null,
          inputTokens: aiResp.inputTokens,
          outputTokens: aiResp.outputTokens,
          reasoningTokens: aiResp.reasoningTokens,
          measuredNeurons: aiResp.measuredNeurons,
          latencyMs: aiResp.latencyMs,
        };
      }
      const parsed = extractStrictJsonObject(
        aiResp.textOutput,
        projectBriefResultSchema
      );
      if (!parsed.ok) {
        return {
          parsedOk: false,
          errorCode: parsed.code,
          httpStatus: 502,
          data: null,
          inputTokens: aiResp.inputTokens,
          outputTokens: aiResp.outputTokens,
          reasoningTokens: aiResp.reasoningTokens,
          measuredNeurons: aiResp.measuredNeurons,
          latencyMs: aiResp.latencyMs,
        };
      }
      return {
        parsedOk: true,
        errorCode: null,
        httpStatus: 201,
        data: parsed.data,
        inputTokens: aiResp.inputTokens,
        outputTokens: aiResp.outputTokens,
        reasoningTokens: aiResp.reasoningTokens,
        measuredNeurons: aiResp.measuredNeurons,
        latencyMs: aiResp.latencyMs,
      };
    },
  });

  if (!persistedRun.ok) {
    return {
      ok: false,
      status: persistedRun.status,
      code: persistedRun.code,
      message: persistedRun.message,
      snapshot,
    };
  }

  const remainingAfter = Math.max(0, cfg.dailyLimit - (dailyUsed + 1));
  return {
    ok: true,
    status: persistedRun.persisted ? 201 : 200,
    data: {
      configured: cfg.configured,
      enabled: cfg.enabled,
      persisted: persistedRun.persisted,
      cached: false,
      dailyRemaining: remainingAfter,
      dailyLimit: cfg.dailyLimit,
      unavailableReason: null,
      snapshot,
      aiSummary: persistedRun.data,
      generatedAt: persistedRun.generatedAt,
    },
  };
}

export async function getWeeklyProjectReport(params: {
  userId: string;
  projectId?: string | null;
}): Promise<
  | { ok: true; data: WeeklyReportResponsePayload }
  | { ok: false; status: 400 | 403; code: string; message: string }
> {
  const scope = await resolveAuthorizedManagerScope(
    params.userId,
    params.projectId
  );
  if (!scope.ok) return scope;

  const cfg = getAiRuntimeConfig();
  const [raw, dailyUsed] = await Promise.all([
    loadAuthorizedIntelligenceData(scope.targetProjectIds),
    cfg.enabled && cfg.configured ? countTotalDailyAiCalls() : Promise.resolve(0),
  ]);

  const snapshot = computeWeeklyIntelligenceSnapshot(raw, scope.requestedProjectId);
  const cacheProjectId =
    scope.requestedProjectId ??
    (scope.targetProjectIds.length === 1 ? scope.targetProjectIds[0] : null);
  const fp = buildSnapshotFingerprint({
    reportType: "weekly_report",
    periodKey: snapshot.periodKey,
    snapshot,
    modelId: cfg.activeModelId,
  });

  const cached =
    cfg.enabled && cfg.configured && cacheProjectId
      ? await readCachedReport({
          projectId: cacheProjectId,
          reportType: "weekly_report",
          periodKey: snapshot.periodKey,
          inputSha256: fp,
          schema: weeklyReportResultSchema,
        })
      : { tableAvailable: true, cachedResult: null, generatedAt: null };

  return {
    ok: true,
    data: {
      configured: cfg.configured,
      enabled: cfg.enabled,
      persisted: Boolean(cached.cachedResult && cached.tableAvailable),
      cached: Boolean(cached.cachedResult),
      dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
      dailyLimit: cfg.dailyLimit,
      unavailableReason:
        !cfg.enabled || !cfg.configured
          ? formatCustomerFriendlyAiError("AI_NOT_CONFIGURED")
          : null,
      snapshot,
      aiReport: cached.cachedResult,
      generatedAt: cached.generatedAt,
    },
  };
}

export async function generateWeeklyProjectReport(params: {
  actorId: string;
  projectId?: string | null;
  forceRegenerate?: boolean;
}): Promise<
  | { ok: true; status: number; data: WeeklyReportResponsePayload }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      snapshot?: DeterministicWeeklySnapshot;
    }
> {
  const scope = await resolveAuthorizedManagerScope(
    params.actorId,
    params.projectId
  );
  if (!scope.ok) return scope;

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatCustomerFriendlyAiError("AI_NOT_CONFIGURED"),
    };
  }

  const rate = await checkRateLimit({
    actorKey: params.actorId,
    endpoint: "POST:/api/manager/ai-intelligence/weekly-report",
    limit: 15,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatCustomerFriendlyAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED"
      ),
    };
  }

  const raw = await loadAuthorizedIntelligenceData(scope.targetProjectIds);
  const snapshot = computeWeeklyIntelligenceSnapshot(raw, scope.requestedProjectId);

  if (
    snapshot.projectCount === 0 ||
    (!snapshot.hasAnyWeeklyRecords && snapshot.totalMilestones === 0)
  ) {
    const dailyUsed = await countTotalDailyAiCalls();
    const emptyReport: WeeklyReportAiResult = {
      executive_summary: `Not enough project information was recorded during ${snapshot.periodLabel}.`,
      work_completed_summary: "No completed milestones or site updates were recorded this week.",
      pending_and_upcoming_summary: "No milestones have been added to track yet.",
      evidence_review_summary: "No photo submissions were received this week.",
      key_changes_summary: "No project status changes were recorded this week.",
      attention_items: [],
      recommended_next_steps: [
        snapshot.projectCount === 0
          ? "Create a project to begin tracking weekly updates."
          : "Add milestones and assign workers so weekly activity is captured.",
      ],
      insufficient_data: true,
    };

    return {
      ok: true,
      status: 200,
      data: {
        configured: cfg.configured,
        enabled: cfg.enabled,
        persisted: false,
        cached: false,
        dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
        dailyLimit: cfg.dailyLimit,
        unavailableReason: null,
        snapshot,
        aiReport: emptyReport,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  const fp = buildSnapshotFingerprint({
    reportType: "weekly_report",
    periodKey: snapshot.periodKey,
    snapshot,
    modelId: cfg.activeModelId,
  });

  const cacheProjectId =
    scope.requestedProjectId ??
    (scope.targetProjectIds.length === 1 ? scope.targetProjectIds[0] : null);

  if (!params.forceRegenerate && cacheProjectId) {
    const cached = await readCachedReport({
      projectId: cacheProjectId,
      reportType: "weekly_report",
      periodKey: snapshot.periodKey,
      inputSha256: fp,
      schema: weeklyReportResultSchema,
    });
    if (cached.cachedResult) {
      const dailyUsed = await countTotalDailyAiCalls();
      return {
        ok: true,
        status: 200,
        data: {
          configured: cfg.configured,
          enabled: cfg.enabled,
          persisted: true,
          cached: true,
          dailyRemaining: Math.max(0, cfg.dailyLimit - dailyUsed),
          dailyLimit: cfg.dailyLimit,
          unavailableReason: null,
          snapshot,
          aiReport: cached.cachedResult,
          generatedAt: cached.generatedAt,
        },
      };
    }
  }

  const dailyUsed = await countTotalDailyAiCalls();
  if (dailyUsed >= cfg.dailyLimit) {
    return {
      ok: false,
      status: 429,
      code: "APP_DAILY_CAP_REACHED",
      message: formatCustomerFriendlyAiError("APP_DAILY_CAP_REACHED"),
      snapshot,
    };
  }

  const persistedRun = await persistReportWithClaim<WeeklyReportAiResult>({
    actorId: params.actorId,
    projectId: cacheProjectId,
    reportType: "weekly_report",
    periodKey: snapshot.periodKey,
    periodStartIso: snapshot.periodStartIso,
    periodEndIso: snapshot.periodEndIso,
    modelId: cfg.activeModelId,
    inputSha256: fp,
    snapshot,
    executeCall: async () => {
      const messages = buildWeeklyReportMessages(snapshot);
      const aiResp = await invokeCloudflareAi({
        accountId: cfg.accountId,
        apiToken: cfg.apiToken,
        modelId: cfg.activeModelId,
        messages,
        maxTokens: AI_TEXT_MAX_TOKENS,
      });
      if (!aiResp.ok) {
        return {
          parsedOk: false,
          errorCode: aiResp.errorCode,
          httpStatus: aiResp.httpStatus,
          data: null,
          inputTokens: aiResp.inputTokens,
          outputTokens: aiResp.outputTokens,
          reasoningTokens: aiResp.reasoningTokens,
          measuredNeurons: aiResp.measuredNeurons,
          latencyMs: aiResp.latencyMs,
        };
      }
      const parsed = extractStrictJsonObject(
        aiResp.textOutput,
        weeklyReportResultSchema
      );
      if (!parsed.ok) {
        return {
          parsedOk: false,
          errorCode: parsed.code,
          httpStatus: 502,
          data: null,
          inputTokens: aiResp.inputTokens,
          outputTokens: aiResp.outputTokens,
          reasoningTokens: aiResp.reasoningTokens,
          measuredNeurons: aiResp.measuredNeurons,
          latencyMs: aiResp.latencyMs,
        };
      }
      return {
        parsedOk: true,
        errorCode: null,
        httpStatus: 201,
        data: parsed.data,
        inputTokens: aiResp.inputTokens,
        outputTokens: aiResp.outputTokens,
        reasoningTokens: aiResp.reasoningTokens,
        measuredNeurons: aiResp.measuredNeurons,
        latencyMs: aiResp.latencyMs,
      };
    },
  });

  if (!persistedRun.ok) {
    return {
      ok: false,
      status: persistedRun.status,
      code: persistedRun.code,
      message: persistedRun.message,
      snapshot,
    };
  }

  const remainingAfter = Math.max(0, cfg.dailyLimit - (dailyUsed + 1));
  return {
    ok: true,
    status: persistedRun.persisted ? 201 : 200,
    data: {
      configured: cfg.configured,
      enabled: cfg.enabled,
      persisted: persistedRun.persisted,
      cached: false,
      dailyRemaining: remainingAfter,
      dailyLimit: cfg.dailyLimit,
      unavailableReason: null,
      snapshot,
      aiReport: persistedRun.data,
      generatedAt: persistedRun.generatedAt,
    },
  };
}

export async function askManagerAssistant(params: {
  actorId: string;
  question: string;
  projectId?: string | null;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<
  | { ok: true; data: AssistantAnswerPayload }
  | { ok: false; status: number; code: string; message: string }
> {
  const scope = await resolveAuthorizedManagerScope(
    params.actorId,
    params.projectId
  );
  if (!scope.ok) return scope;

  const cfg = getAiRuntimeConfig();
  if (!cfg.enabled || !cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: "AI_NOT_CONFIGURED",
      message: formatCustomerFriendlyAiError("AI_NOT_CONFIGURED"),
    };
  }

  const rate = await checkRateLimit({
    actorKey: params.actorId,
    endpoint: "POST:/api/manager/ai-intelligence/assistant",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: rate.unavailable ? 503 : 429,
      code: rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: formatCustomerFriendlyAiError(
        rate.unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED"
      ),
    };
  }

  const raw = await loadAuthorizedIntelligenceData(scope.targetProjectIds);
  const dailyUsed = await countTotalDailyAiCalls();

  if (raw.projects.length === 0) {
    return {
      ok: true,
      data: {
        answer:
          "You don't have any assigned projects yet. Create a project or ask an administrator to invite you as a Manager first.",
        referencedProjects: [],
        actionLinks: [{ label: "View Projects", href: "/manager/projects" }],
        missingInformationNote: "No project records are assigned to your account.",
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
      message: formatCustomerFriendlyAiError("APP_DAILY_CAP_REACHED"),
    };
  }

  const context = buildPortfolioAssistantContext(raw);
  const authorizedProjectMap = new Map(raw.projects.map((p) => [p.id, p.name]));
  const messages = buildManagerAssistantMessages({
    question: params.question,
    context,
    history: params.history ?? [],
  });

  await recordAssistantProviderCall(params.actorId);
  const aiResp = await invokeCloudflareAi({
    accountId: cfg.accountId,
    apiToken: cfg.apiToken,
    modelId: cfg.activeModelId,
    messages,
    maxTokens: 700,
  });

  if (!aiResp.ok) {
    return {
      ok: false,
      status: aiResp.httpStatus,
      code: aiResp.errorCode ?? "PROVIDER_UNAVAILABLE",
      message: formatCustomerFriendlyAiError(aiResp.errorCode),
    };
  }

  const parsed = extractStrictJsonObject(
    aiResp.textOutput,
    assistantAiRawResultSchema
  );
  if (!parsed.ok) {
    return {
      ok: false,
      status: 502,
      code: parsed.code,
      message: formatCustomerFriendlyAiError(parsed.code),
    };
  }

  const referencedProjects = resolveSafeReferencedProjects({
    rawProjectIds: parsed.data.referenced_project_ids,
    authorizedProjectMap,
  });
  const actionLinks = resolveSafeAssistantActions({
    rawTargets: parsed.data.action_targets,
    authorizedProjectMap,
  });

  return {
    ok: true,
    data: {
      answer: parsed.data.answer,
      referencedProjects,
      actionLinks,
      missingInformationNote: parsed.data.missing_information_note,
      followUpQuestions: parsed.data.follow_up_questions,
      dailyRemaining: Math.max(0, cfg.dailyLimit - (dailyUsed + 1)),
      dailyLimit: cfg.dailyLimit,
    },
  };
}
