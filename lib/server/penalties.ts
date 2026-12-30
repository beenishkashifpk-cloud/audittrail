import "server-only";

import crypto from "node:crypto";
import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import {
  calculateMilestonePenalty,
  computeCandidateLateDates,
  type SubmissionAttemptWindow,
  type WeatherDayInput,
} from "@/lib/domain/penalties";
import type {
  MilestoneStatus,
  NotificationRecord,
  PenaltyAssessment,
  PenaltyDayBreakdown,
  ProjectPolicy,
  SubmissionReviewStatus,
  WeatherRecord,
} from "@/lib/domain/types";
import {
  formatRecipientDisplayLabel,
  sanitizeCustomerNotificationText,
} from "@/lib/domain/manager-labels";
import {
  getUserProjectMemberships,
  verifyProjectRole,
} from "@/lib/server/auth";
import {
  isRealResendKeyConfigured,
  queueAndAttemptNotification,
} from "@/lib/server/notifications";
import { checkRateLimit } from "@/lib/server/rate-limit";
import {
  classifyWeatherThreshold,
  toLocalDateString,
} from "@/lib/domain/weather";
import {
  ensureSiteWeatherForDates,
  fetchSiteWeatherForDate,
  type SiteWeatherPreviewResult,
} from "@/lib/server/weather";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface PenaltyOverviewItem {
  assessment: PenaltyAssessment | null;
  projectId: string;
  projectName: string;
  milestoneId: string;
  milestoneTitle: string;
  milestoneDueAt: string;
  milestoneStatus: MilestoneStatus;
  siteId: string;
  siteName: string;
  siteTimezone: string;
  siteLatitude: number | null;
  siteLongitude: number | null;
  assignedWorkers: Array<{ id: string; fullName: string }>;
  latestSubmission: {
    id: string;
    attemptNumber: number;
    reviewStatus: SubmissionReviewStatus;
    locationStatus: string;
    distanceFromSiteMeters: number | null;
    receivedAt: string;
  } | null;
  enforcementEnabled: boolean;
  rainWeatherVariable: "precipitation_sum" | "rain_sum" | null;
  rainThresholdMm: number | null;
  gracePeriodHours: number | null;
  overriddenByName: string | null;
  policyConfigured: boolean;
  missingPolicyFields: string[];
}

export interface PenaltyHistoryRow {
  id: string;
  assessmentId: string;
  milestoneTitle: string;
  eventType: string;
  previousStatus: string | null;
  newStatus: string;
  previousAmount: number | null;
  newAmount: number | null;
  actorName: string;
  reason: string | null;
  createdAt: string;
}

export interface ManagerNotificationRow extends NotificationRecord {
  recipient_label: string;
  milestone_title: string | null;
}

export interface ManagerPenaltiesOverview {
  projects: Array<{ id: string; name: string; code: string | null; policy: ProjectPolicy }>;
  selectedProjectId: string | null;
  emailDeliveryConfigured: boolean;
  items: PenaltyOverviewItem[];
  weatherRecords: Array<WeatherRecord & { siteName: string }>;
  history: PenaltyHistoryRow[];
  notifications: ManagerNotificationRow[];
  loadErrors: {
    weather?: string;
    history?: string;
    notifications?: string;
  };
  counts: {
    evaluatedMilestones: number;
    disabledUnconfirmed: number;
    manualReviewRequired: number;
    overridden: number;
    totalRainExemptDays: number;
    weatherChecksCompleted: number | null;
    chargeableDaysTotal: number;
    totalEffectiveAmount: number | null;
    primaryCurrency: string | null;
    failedEmails: number;
  };
}

export async function getManagerPenaltiesOverview(
  userId: string,
  filterProjectId?: string,
  options?: { allowAdminEmpty?: boolean; defaultToFirstProject?: boolean }
): Promise<
  | { ok: true; data: ManagerPenaltiesOverview }
  | { ok: false; status: 403 | 500; code: string; message: string }
> {
  const memberships = await getUserProjectMemberships(userId);
  const managerProjectIds = memberships
    .filter((m) => m.role === "manager")
    .map((m) => m.project_id);

  const emailDeliveryConfigured = isRealResendKeyConfigured(
    process.env.RESEND_API_KEY
  );

  if (managerProjectIds.length === 0 && !options?.allowAdminEmpty) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can manage weather exemptions and penalties.",
    };
  }

  if (filterProjectId && !managerProjectIds.includes(filterProjectId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_PROJECT",
      message: "You are not authorized to inspect penalties for that project.",
    };
  }

  if (managerProjectIds.length === 0) {
    return {
      ok: true,
      data: {
        projects: [],
        selectedProjectId: null,
        emailDeliveryConfigured,
        items: [],
        weatherRecords: [],
        history: [],
        notifications: [],
        loadErrors: {},
        counts: {
          evaluatedMilestones: 0,
          disabledUnconfirmed: 0,
          manualReviewRequired: 0,
          overridden: 0,
          totalRainExemptDays: 0,
          weatherChecksCompleted: 0,
          chargeableDaysTotal: 0,
          totalEffectiveAmount: null,
          primaryCurrency: null,
          failedEmails: 0,
        },
      },
    };
  }

  const supabase = await createServerSupabaseClient();

  let targetProjectIds = filterProjectId ? [filterProjectId] : managerProjectIds;
  let preloadedProjects: Array<{ id: string; name: string; code: string | null }> | null =
    null;
  let preloadedPolicies: ProjectPolicy[] | null = null;

  // Scope initial page load strictly to the first configured project so counts,
  // tabs, Weather History, Manager Decisions, and Notifications never mix projects.
  if (!filterProjectId && options?.defaultToFirstProject) {
    const [projRes, polRes] = await Promise.all([
      supabase
        .from("projects")
        .select("id, name, code")
        .in("id", managerProjectIds)
        .order("name", { ascending: true }),
      supabase
        .from("project_policies")
        .select("*")
        .in("project_id", managerProjectIds),
    ]);
    const initialErr = projRes.error ?? polRes.error;
    if (initialErr) {
      console.error("[penalties:PENALTIES_LOAD_FAILED]", initialErr);
      const { safeMessage } = sanitizeDatabaseError(
        initialErr,
        "Unable to load delays and weather data right now."
      );
      return {
        ok: false,
        status: 500,
        code: "PENALTIES_LOAD_FAILED",
        message: safeMessage,
      };
    }
    preloadedProjects = (projRes.data ?? []) as Array<{
      id: string;
      name: string;
      code: string | null;
    }>;
    preloadedPolicies = (polRes.data ?? []) as ProjectPolicy[];
    const configuredIds = new Set(preloadedPolicies.map((p) => p.project_id));
    const firstConfigured = preloadedProjects.find((p) => configuredIds.has(p.id));
    targetProjectIds = firstConfigured ? [firstConfigured.id] : [];
  }

  const [
    projectsRes,
    policiesRes,
    sitesRes,
    siteCoordsRpcResults,
    milestonesRes,
    assignmentsRes,
    submissionsRes,
    assessmentsRes,
    historyRes,
    notificationsRes,
  ] = await Promise.all([
    preloadedProjects
      ? Promise.resolve({ data: preloadedProjects, error: null })
      : supabase
          .from("projects")
          .select("id, name, code")
          .in("id", managerProjectIds)
          .order("name", { ascending: true }),
    preloadedPolicies
      ? Promise.resolve({ data: preloadedPolicies, error: null })
      : supabase
          .from("project_policies")
          .select("*")
          .in("project_id", managerProjectIds),
    targetProjectIds.length > 0
      ? supabase
          .from("sites")
          .select("id, project_id, name, timezone")
          .in("project_id", targetProjectIds)
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? Promise.all(
          targetProjectIds.map((pid) =>
            supabase.rpc("get_project_sites", { p_project_id: pid })
          )
        )
      : Promise.resolve([]),
    targetProjectIds.length > 0
      ? supabase
          .from("milestones")
          .select("id, project_id, site_id, title, due_at, status")
          .in("project_id", targetProjectIds)
          .order("due_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? supabase
          .from("milestone_assignments")
          .select("milestone_id, worker_id")
          .in("project_id", targetProjectIds)
          .eq("status", "active")
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? supabase
          .from("submissions")
          .select(
            "id, milestone_id, attempt_number, review_status, location_status, distance_from_site_meters, received_at"
          )
          .in("project_id", targetProjectIds)
          .order("attempt_number", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? supabase
          .from("penalty_assessments")
          .select("*")
          .in("project_id", targetProjectIds)
          .order("calculated_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? supabase
          .from("penalty_assessment_history")
          .select("*")
          .in("project_id", targetProjectIds)
          .order("created_at", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: [], error: null }),
    targetProjectIds.length > 0
      ? supabase
          .from("notifications")
          .select("*")
          .in("project_id", targetProjectIds)
          .order("created_at", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const overviewLoadError =
    assessmentsRes.error ??
    milestonesRes.error ??
    sitesRes.error ??
    policiesRes.error ??
    projectsRes.error;
  if (overviewLoadError) {
    console.error("[penalties:PENALTIES_LOAD_FAILED]", overviewLoadError);
    const { safeMessage } = sanitizeDatabaseError(
      overviewLoadError,
      "Unable to load penalty and weather overview right now."
    );
    return {
      ok: false,
      status: 500,
      code: "PENALTIES_LOAD_FAILED",
      message: safeMessage,
    };
  }

  const siteCoordsById = new Map<
    string,
    { latitude: number | null; longitude: number | null }
  >();
  for (const res of siteCoordsRpcResults) {
    if (!res.error && Array.isArray(res.data)) {
      for (const r of res.data as Array<Record<string, unknown>>) {
        if (typeof r.id === "string") {
          siteCoordsById.set(r.id, {
            latitude:
              typeof r.latitude === "number" || typeof r.latitude === "string"
                ? Number(r.latitude)
                : null,
            longitude:
              typeof r.longitude === "number" || typeof r.longitude === "string"
                ? Number(r.longitude)
                : null,
          });
        }
      }
    }
  }

  const sites = sitesRes.data ?? [];
  const siteIds = sites.map((s) => s.id as string);
  const assignmentRows = assignmentsRes.data ?? [];
  const actorIds = Array.from(
    new Set(
      [
        ...(assessmentsRes.data ?? []).map((a) => a.overridden_by as string | null),
        ...(historyRes.data ?? []).map((h) => h.actor_id as string | null),
        ...(notificationsRes.data ?? []).map(
          (n) => n.recipient_user_id as string | null
        ),
        ...assignmentRows.map((a) => a.worker_id as string | null),
      ].filter((id): id is string => Boolean(id))
    )
  );

  // Fetch weather history and actor display names in parallel to remove a serial round-trip
  const [weatherRes, profileRes] = await Promise.all([
    siteIds.length > 0
      ? supabase
          .from("weather_records")
          .select("*")
          .in("site_id", siteIds)
          .order("local_date", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
    actorIds.length > 0
      ? supabase.from("profiles").select("id, full_name").in("id", actorIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const loadErrors: ManagerPenaltiesOverview["loadErrors"] = {};
  if (weatherRes.error) {
    console.error("[penalties:WEATHER_LOAD_FAILED]", weatherRes.error);
    loadErrors.weather =
      "Unable to load saved weather records right now. Try Refresh Data.";
  }
  if (historyRes.error) {
    console.error("[penalties:HISTORY_LOAD_FAILED]", historyRes.error);
    loadErrors.history =
      "Unable to load manager decision history right now. Try Refresh Data.";
  }
  if (notificationsRes.error) {
    console.error("[penalties:NOTIFICATIONS_LOAD_FAILED]", notificationsRes.error);
    loadErrors.notifications =
      "Unable to load notifications right now. Try Refresh Data.";
  }
  if (profileRes.error) {
    console.error("[penalties:PROFILES_LOAD_FAILED]", profileRes.error);
  }

  const weatherRows = weatherRes.error ? [] : weatherRes.data ?? [];
  const profileRows = profileRes.error ? [] : profileRes.data ?? [];

  const profileMap = new Map(
    (profileRows ?? []).map((p) => [p.id as string, p.full_name as string])
  );
  const policyByProject = new Map(
    (policiesRes.data ?? []).map((p) => [p.project_id as string, p as ProjectPolicy])
  );
  const projectById = new Map(
    (projectsRes.data ?? []).map((p) => [p.id as string, p])
  );
  const siteById = new Map(sites.map((s) => [s.id as string, s]));
  const assessmentByMilestone = new Map(
    (assessmentsRes.data ?? []).map((a) => [
      a.milestone_id as string,
      {
        ...(a as PenaltyAssessment),
        total_late_days: Number(a.total_late_days),
        rain_exempt_days: Number(a.rain_exempt_days),
        manual_review_days: Number(a.manual_review_days),
        chargeable_days: Number(a.chargeable_days),
        rate_per_day_snapshot:
          a.rate_per_day_snapshot !== null ? Number(a.rate_per_day_snapshot) : null,
        computed_amount: a.computed_amount !== null ? Number(a.computed_amount) : null,
        override_amount: a.override_amount !== null ? Number(a.override_amount) : null,
        breakdown: Array.isArray(a.breakdown)
          ? (a.breakdown as PenaltyDayBreakdown[])
          : [],
      },
    ])
  );
  const milestoneById = new Map(
    (milestonesRes.data ?? []).map((m) => [m.id as string, m])
  );

  const workersByMilestone = new Map<string, Array<{ id: string; fullName: string }>>();
  for (const a of assignmentRows) {
    const mid = a.milestone_id as string;
    const wid = a.worker_id as string;
    const arr = workersByMilestone.get(mid) ?? [];
    arr.push({
      id: wid,
      fullName: profileMap.get(wid) ?? "Assigned Worker",
    });
    workersByMilestone.set(mid, arr);
  }

  const latestSubByMilestone = new Map<
    string,
    PenaltyOverviewItem["latestSubmission"]
  >();
  for (const s of submissionsRes.data ?? []) {
    const mid = s.milestone_id as string;
    if (!latestSubByMilestone.has(mid)) {
      latestSubByMilestone.set(mid, {
        id: s.id as string,
        attemptNumber: Number(s.attempt_number),
        reviewStatus: s.review_status as SubmissionReviewStatus,
        locationStatus: String(s.location_status ?? "unavailable"),
        distanceFromSiteMeters:
          s.distance_from_site_meters !== null &&
          s.distance_from_site_meters !== undefined
            ? Number(s.distance_from_site_meters)
            : null,
        receivedAt: s.received_at as string,
      });
    }
  }

  const items: PenaltyOverviewItem[] = (milestonesRes.data ?? []).map((m) => {
    const proj = projectById.get(m.project_id as string);
    const site = siteById.get(m.site_id as string);
    const coords = siteCoordsById.get(m.site_id as string);
    const assessment = assessmentByMilestone.get(m.id as string) ?? null;
    const pol = policyByProject.get(m.project_id as string);
    const missing: string[] = [];
    if (pol) {
      if (!pol.penalty_currency) missing.push("penalty_currency");
      if (pol.penalty_rate_per_day === null) missing.push("penalty_rate_per_day");
      if (!pol.rain_weather_variable) missing.push("rain_weather_variable");
      if (pol.rain_threshold_mm === null) missing.push("rain_threshold_mm");
      if (!pol.deadline_day_mode) missing.push("deadline_day_mode");
      if (!pol.resubmission_clock_policy) missing.push("resubmission_clock_policy");
    }

    return {
      assessment,
      projectId: m.project_id as string,
      projectName: (proj?.name as string) ?? "Project",
      milestoneId: m.id as string,
      milestoneTitle: m.title as string,
      milestoneDueAt: m.due_at as string,
      milestoneStatus: m.status as MilestoneStatus,
      siteId: m.site_id as string,
      siteName: (site?.name as string) ?? "Site",
      siteTimezone: (site?.timezone as string) ?? "UTC",
      siteLatitude: coords?.latitude ?? null,
      siteLongitude: coords?.longitude ?? null,
      assignedWorkers: workersByMilestone.get(m.id as string) ?? [],
      latestSubmission: latestSubByMilestone.get(m.id as string) ?? null,
      enforcementEnabled: Boolean(pol?.penalty_enforcement_enabled),
      rainWeatherVariable: pol?.rain_weather_variable ?? null,
      rainThresholdMm:
        pol?.rain_threshold_mm !== null && pol?.rain_threshold_mm !== undefined
          ? Number(pol.rain_threshold_mm)
          : null,
      gracePeriodHours:
        pol?.grace_period_hours !== null && pol?.grace_period_hours !== undefined
          ? Number(pol.grace_period_hours)
          : null,
      overriddenByName: assessment?.overridden_by
        ? profileMap.get(assessment.overridden_by) ?? "Project Manager"
        : null,
      policyConfigured: Boolean(pol?.penalty_enforcement_enabled && missing.length === 0),
      missingPolicyFields: missing,
    };
  });

  const weatherRecords = (weatherRows ?? []).map((w) => ({
    ...(w as WeatherRecord),
    rainfall_mm: w.rainfall_mm !== null ? Number(w.rainfall_mm) : null,
    siteName: (siteById.get(w.site_id as string)?.name as string) ?? "Site",
  }));

  const history: PenaltyHistoryRow[] = (
    historyRes.error ? [] : historyRes.data ?? []
  ).map((h) => ({
    id: h.id as string,
    assessmentId: h.assessment_id as string,
    milestoneTitle:
      (milestoneById.get(h.milestone_id as string)?.title as string) ?? "Milestone",
    eventType: h.event_type as string,
    previousStatus: (h.previous_status as string | null) ?? null,
    newStatus: h.new_status as string,
    previousAmount: h.previous_amount !== null ? Number(h.previous_amount) : null,
    newAmount: h.new_amount !== null ? Number(h.new_amount) : null,
    actorName: profileMap.get(h.actor_id as string) ?? "Project Manager",
    reason: (h.reason as string | null) ?? null,
    createdAt: h.created_at as string,
  }));

  const notifications: ManagerNotificationRow[] = (
    notificationsRes.error ? [] : notificationsRes.data ?? []
  ).map((raw) => {
    const n = raw as NotificationRecord;
    const payloadObj =
      n.payload && typeof n.payload === "object" ? n.payload : {};
    const payloadMilestone =
      typeof payloadObj.milestoneTitle === "string"
        ? payloadObj.milestoneTitle
        : null;
    const payloadRecipientName =
      typeof payloadObj.recipientName === "string"
        ? payloadObj.recipientName
        : null;
    const resolvedName =
      (n.recipient_user_id ? profileMap.get(n.recipient_user_id) : null) ??
      payloadRecipientName;
    return {
      ...n,
      last_error: sanitizeCustomerNotificationText(n.last_error),
      recipient_label: formatRecipientDisplayLabel({
        recipientName: resolvedName,
        recipientEmail: n.recipient_email,
        eventType: n.event_type,
      }),
      milestone_title:
        payloadMilestone ??
        (n.milestone_id
          ? (milestoneById.get(n.milestone_id)?.title as string) ?? null
          : null),
    };
  });

  const assessedOnly = items
    .map((i) => i.assessment)
    .filter((a): a is PenaltyAssessment => Boolean(a));
  const configuredProjects = (projectsRes.data ?? [])
    .map((p) => {
      const policy = policyByProject.get(p.id as string);
      return policy
        ? {
            id: p.id as string,
            name: p.name as string,
            code: (p.code as string | null) ?? null,
            policy,
          }
        : null;
    })
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const selectedProjectId =
    targetProjectIds.length === 1
      ? targetProjectIds[0]
      : configuredProjects[0]?.id ?? null;

  const enforcedAssessments = assessedOnly.filter((a) => a.enforcement_enabled);
  const currencyValues = enforcedAssessments
    .map((a) => a.currency_snapshot)
    .filter((c): c is string => Boolean(c));
  const primaryCurrency =
    currencyValues[0] ??
    (selectedProjectId
      ? policyByProject.get(selectedProjectId)?.penalty_currency ?? null
      : null);
  const totalEffectiveAmount =
    enforcedAssessments.length > 0
      ? enforcedAssessments.reduce(
          (sum, a) => sum + (a.override_amount ?? a.computed_amount ?? 0),
          0
        )
      : null;

  return {
    ok: true,
    data: {
      projects: configuredProjects,
      selectedProjectId,
      emailDeliveryConfigured,
      items,
      weatherRecords,
      history,
      notifications,
      loadErrors,
      counts: {
        evaluatedMilestones: assessedOnly.length,
        disabledUnconfirmed: assessedOnly.filter(
          (a) => a.status === "disabled_unconfirmed"
        ).length,
        manualReviewRequired: assessedOnly.filter(
          (a) => a.status === "manual_review_required"
        ).length,
        overridden: assessedOnly.filter((a) => a.status === "overridden").length,
        totalRainExemptDays: assessedOnly.reduce(
          (sum, a) => sum + a.rain_exempt_days,
          0
        ),
        weatherChecksCompleted: loadErrors.weather
          ? null
          : weatherRecords.filter((w) => w.fetch_status === "success").length,
        chargeableDaysTotal: assessedOnly.reduce(
          (sum, a) => sum + a.chargeable_days,
          0
        ),
        totalEffectiveAmount,
        primaryCurrency,
        failedEmails: notifications.filter((n) => n.delivery_status === "failed")
          .length,
      },
    },
  };
}

/**
 * Evaluates (or recalculates) penalties and Open-Meteo weather exemptions across a
 * project's milestones strictly on the server inside locked PostgreSQL transactions.
 */
export async function evaluateProjectPenalties(params: {
  actorId: string;
  projectId: string;
  milestoneId?: string;
  preserveOverride?: boolean;
}): Promise<
  | {
      ok: true;
      evaluatedCount: number;
      results: Array<{ milestoneId: string; status: string; chargeableDays: number; computedAmount: number | null }>;
    }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, projectId, milestoneId, preserveOverride = true } = params;

  const role = await verifyProjectRole(projectId, actorId, ["manager"]);
  if (!role) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can evaluate milestone penalties.",
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/manager/penalties",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return rate.unavailable
      ? {
          ok: false,
          status: 503,
          code: "RATE_LIMIT_UNAVAILABLE",
          message: "Rate-limit check is temporarily unavailable. Please retry shortly.",
        }
      : {
          ok: false,
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many penalty evaluation requests. Wait a moment and retry.",
        };
  }

  const admin = createAdminSupabaseClient();

  const [policyRes, projRes, sitesRes, milestonesRes] = await Promise.all([
    admin
      .from("project_policies")
      .select("*")
      .eq("project_id", projectId)
      .maybeSingle(),
    admin.from("projects").select("id, name").eq("id", projectId).maybeSingle(),
    admin
      .from("sites")
      .select("id, name, timezone")
      .eq("project_id", projectId),
    (() => {
      let q = admin
        .from("milestones")
        .select("id, site_id, title, due_at, status, reviewed_at")
        .eq("project_id", projectId);
      if (milestoneId) q = q.eq("id", milestoneId);
      return q;
    })(),
  ]);

  if (policyRes.error) {
    console.error("[penalties:POLICY_LOAD_FAILED]", policyRes.error);
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      policyRes.error,
      "Unable to load project delay rules right now."
    );
    return {
      ok: false,
      status: isMissingObject ? 503 : 500,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "POLICY_LOAD_FAILED",
      message: safeMessage,
    };
  }

  if (!policyRes.data) {
    return {
      ok: false,
      status: 404,
      code: "POLICY_NOT_FOUND",
      message:
        "Delay and weather settings are not configured for this project yet. Open Project Settings to review and save them first.",
    };
  }

  const policy = policyRes.data as ProjectPolicy;
  const projectName = (projRes.data?.name as string) ?? "Project";
  const siteMap = new Map((sitesRes.data ?? []).map((s) => [s.id as string, s]));
  const targetMilestones = milestonesRes.data ?? [];

  if (targetMilestones.length === 0) {
    return { ok: true, evaluatedCount: 0, results: [] };
  }

  const milestoneIds = targetMilestones.map((m) => m.id as string);
  const [subsRes, histRes] = await Promise.all([
    admin
      .from("submissions")
      .select("id, milestone_id, received_at, review_status")
      .in("milestone_id", milestoneIds)
      .order("received_at", { ascending: true }),
    admin
      .from("milestone_status_history")
      .select("milestone_id, submission_id, old_status, new_status, created_at")
      .in("milestone_id", milestoneIds)
      .order("created_at", { ascending: true }),
  ]);

  const decisionTimeBySub = new Map<string, string>();
  for (const h of histRes.data ?? []) {
    if (
      h.submission_id &&
      h.old_status === "submitted" &&
      (h.new_status === "approved" || h.new_status === "rejected")
    ) {
      decisionTimeBySub.set(h.submission_id as string, h.created_at as string);
    }
  }

  const subsByMilestone = new Map<string, SubmissionAttemptWindow[]>();
  for (const s of subsRes.data ?? []) {
    const mid = s.milestone_id as string;
    const arr = subsByMilestone.get(mid) ?? [];
    arr.push({
      submissionId: s.id as string,
      receivedAt: s.received_at as string,
      reviewStatus: s.review_status as SubmissionReviewStatus,
      reviewedAt: decisionTimeBySub.get(s.id as string) ?? null,
    });
    subsByMilestone.set(mid, arr);
  }

  // Group required weather dates per site so we batch Open-Meteo lookups cleanly
  const nowIso = new Date().toISOString();
  const datesBySite = new Map<string, Set<string>>();
  for (const m of targetMilestones) {
    const site = siteMap.get(m.site_id as string);
    const tz = (site?.timezone as string) ?? "UTC";
    const win = computeCandidateLateDates({
      milestoneDueAt: m.due_at as string,
      milestoneStatus: m.status as MilestoneStatus,
      milestoneReviewedAt: (m.reviewed_at as string | null) ?? null,
      siteTimezone: tz,
      gracePeriodHours: policy.grace_period_hours,
      resubmissionClockPolicy: policy.resubmission_clock_policy,
      submissions: subsByMilestone.get(m.id as string) ?? [],
      nowIso,
    });
    // Decouple informational weather evaluation from financial enforcement:
    // fetch Open-Meteo whenever weather rules are configured on the project,
    // even if penalty_enforcement_enabled is FALSE.
    const weatherRulesConfigured =
      Boolean(policy.rain_weather_variable) &&
      policy.rain_threshold_mm !== null &&
      policy.rain_threshold_mm !== undefined;
    if (win.candidateDates.length > 0 && weatherRulesConfigured) {
      const set = datesBySite.get(m.site_id as string) ?? new Set<string>();
      for (const d of win.candidateDates) set.add(d);
      datesBySite.set(m.site_id as string, set);
    }
  }

  const weatherBySite = new Map<string, Map<string, WeatherDayInput>>();
  const variable = policy.rain_weather_variable ?? "precipitation_sum";
  const allowProvisional =
    policy.weather_archive_lag_policy === "provisional_forecast";

  for (const [siteId, dateSet] of datesBySite.entries()) {
    const ensured = await ensureSiteWeatherForDates({
      siteId,
      dates: Array.from(dateSet),
      weatherVariable: variable,
      allowProvisionalForecast: allowProvisional,
    });
    const map = new Map<string, WeatherDayInput>();
    for (const [d, rec] of ensured.entries()) {
      map.set(d, {
        localDate: d,
        rainfallMm: rec.rainfallMm,
        weatherVariable: rec.weatherVariable,
        dataSource: rec.dataSource,
        fetchStatus: rec.fetchStatus,
        precipitationHours: rec.precipitationHours ?? null,
        retrievedAt: rec.fetchedAt,
      });
    }
    weatherBySite.set(siteId, map);
  }

  const results: Array<{
    milestoneId: string;
    status: string;
    chargeableDays: number;
    computedAmount: number | null;
  }> = [];

  for (const m of targetMilestones) {
    const site = siteMap.get(m.site_id as string);
    const tz = (site?.timezone as string) ?? "UTC";
    const calc = calculateMilestonePenalty({
      milestoneDueAt: m.due_at as string,
      milestoneStatus: m.status as MilestoneStatus,
      milestoneReviewedAt: (m.reviewed_at as string | null) ?? null,
      siteTimezone: tz,
      policy,
      submissions: subsByMilestone.get(m.id as string) ?? [],
      weatherByDate: weatherBySite.get(m.site_id as string) ?? new Map(),
      nowIso,
    });

    const { data: rpcRes, error: rpcErr } = await admin.rpc(
      "upsert_penalty_assessment_atomic",
      {
        p_actor_id: actorId,
        p_milestone_id: m.id,
        p_enforcement_enabled: calc.enforcementEnabled,
        p_status: calc.status,
        p_total_late_days: calc.totalLateDays,
        p_rain_exempt_days: calc.rainExemptDays,
        p_manual_review_days: calc.manualReviewDays,
        p_chargeable_days: calc.chargeableDays,
        p_rate_per_day_snapshot: calc.ratePerDaySnapshot,
        p_currency_snapshot: calc.currencySnapshot,
        p_computed_amount: calc.computedAmount,
        p_breakdown: calc.breakdown,
        p_preserve_override: preserveOverride,
      }
    );

    if (rpcErr) {
      const { isMissingObject, safeMessage } = sanitizeDatabaseError(
        rpcErr,
        "Unable to save penalty assessment right now."
      );
      return {
        ok: false,
        status: isMissingObject ? 503 : 500,
        code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "ASSESSMENT_UPSERT_FAILED",
        message: safeMessage,
      };
    }

    if (!rpcRes?.ok) {
      return {
        ok: false,
        status: Number(rpcRes?.status ?? 500),
        code: String(rpcRes?.code ?? "ASSESSMENT_UPSERT_FAILED"),
        message: String(rpcRes?.message ?? "Failed to persist penalty assessment."),
      };
    }

    const saved = rpcRes.data as PenaltyAssessment;
    results.push({
      milestoneId: m.id as string,
      status: saved.status,
      chargeableDays: Number(saved.chargeable_days),
      computedAmount:
        saved.computed_amount !== null ? Number(saved.computed_amount) : null,
    });

    // Post-commit non-blocking notification when enforcement active and either
    // a rain exemption OR chargeable penalty is recorded (combined to save Resend quota)
    if (calc.enforcementEnabled && (calc.rainExemptDays > 0 || calc.chargeableDays > 0)) {
      const { data: assignees } = await admin
        .from("milestone_assignments")
        .select("worker_id")
        .eq("milestone_id", m.id)
        .eq("status", "active");

      const workerIds = (assignees ?? []).map((a) => a.worker_id as string);
      if (workerIds.length > 0) {
        const { data: workerProfiles } = await admin
          .from("profiles")
          .select("id, full_name, email")
          .in("id", workerIds);

        const eventType =
          calc.chargeableDays > 0
            ? "penalty_applied"
            : "weather_exemption_granted";
        const dedupeSignature = `${eventType}:${m.id}:${calc.chargeableDays}:${calc.rainExemptDays}:${calc.computedAmount ?? 0}`;

        for (const wp of workerProfiles ?? []) {
          await queueAndAttemptNotification({
            projectId,
            milestoneId: m.id as string,
            eventType,
            recipientUserId: wp.id as string,
            recipientEmail: wp.email as string,
            recipientName: (wp.full_name as string) ?? "Assigned Worker",
            subject:
              eventType === "penalty_applied"
                ? `Penalty Assessment Updated: ${m.title} (${projectName})`
                : `Weather Exemption Granted: ${m.title} (${projectName})`,
            summaryText: `${calc.explanation}${
              calc.computedAmount !== null && calc.currencySnapshot
                ? ` Computed amount: ${calc.currencySnapshot} ${calc.computedAmount}.`
                : ""
            }`,
            actionPath: `/worker/capture?milestoneId=${m.id}`,
            dedupeKey: `${dedupeSignature}:${wp.id}`,
            metadata: {
              projectName,
              milestoneTitle: m.title,
              rainExemptDays: calc.rainExemptDays,
              chargeableDays: calc.chargeableDays,
              computedAmount: calc.computedAmount,
              currency: calc.currencySnapshot,
            },
          });
        }
      }
    }
  }

  return {
    ok: true,
    evaluatedCount: results.length,
    results,
  };
}

const uuidSchema = z.string().uuid();

export async function overrideManagerPenaltyAssessment(params: {
  actorId: string;
  assessmentId: string;
  overrideAmount: number;
  overrideReason: string;
  idempotencyKey: string;
}) {
  const {
    actorId,
    assessmentId,
    overrideAmount,
    overrideReason,
    idempotencyKey,
  } = params;

  if (!uuidSchema.safeParse(assessmentId).success) {
    return {
      ok: false as const,
      status: 400,
      code: "INVALID_ASSESSMENT_ID",
      message: "Invalid penalty assessment identifier.",
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/manager/penalties/override",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return rate.unavailable
      ? {
          ok: false as const,
          status: 503,
          code: "RATE_LIMIT_UNAVAILABLE",
          message: "Rate-limit check is temporarily unavailable. Please retry shortly.",
        }
      : {
          ok: false as const,
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many override attempts. Wait a moment before retrying.",
        };
  }

  const admin = createAdminSupabaseClient();
  const { data: row, error: fetchErr } = await admin
    .from("penalty_assessments")
    .select("id, project_id")
    .eq("id", assessmentId)
    .maybeSingle();

  if (fetchErr) {
    console.error("[penalties:ASSESSMENT_LOOKUP_FAILED]", fetchErr);
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      fetchErr,
      "Unable to load this delay record right now."
    );
    return {
      ok: false as const,
      status: isMissingObject ? 503 : 500,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "ASSESSMENT_LOOKUP_FAILED",
      message: safeMessage,
    };
  }

  if (!row) {
    return {
      ok: false as const,
      status: 404,
      code: "ASSESSMENT_NOT_FOUND",
      message:
        "This delay record could not be found. Refresh the page and run Check Weather before recording a decision.",
    };
  }

  const role = await verifyProjectRole(row.project_id as string, actorId, [
    "manager",
  ]);
  if (!role) {
    return {
      ok: false as const,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can override penalty assessments.",
    };
  }

  const requestHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        assessmentId,
        overrideAmount: Math.round(overrideAmount * 100) / 100,
        overrideReason: overrideReason.trim(),
      })
    )
    .digest("hex");

  const { data: rpcRes, error: rpcErr } = await admin.rpc(
    "override_penalty_atomic",
    {
      p_actor_id: actorId,
      p_assessment_id: assessmentId,
      p_override_amount: overrideAmount,
      p_override_reason: overrideReason.trim(),
      p_idempotency_key: idempotencyKey.trim(),
      p_request_hash: requestHash,
    }
  );

  if (rpcErr) {
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      rpcErr,
      "Unable to override penalty assessment right now."
    );
    return {
      ok: false as const,
      status: isMissingObject ? 503 : 500,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "OVERRIDE_RPC_FAILED",
      message: safeMessage,
    };
  }

  if (!rpcRes?.ok) {
    return {
      ok: false as const,
      status: Number(rpcRes?.status ?? 500),
      code: String(rpcRes?.code ?? "OVERRIDE_FAILED"),
      message: String(rpcRes?.message ?? "Failed to record penalty override."),
    };
  }

  return {
    ok: true as const,
    status: Number(rpcRes.status ?? 200),
    replayed: Boolean(rpcRes.replayed),
    data: rpcRes.data as PenaltyAssessment,
  };
}

export interface MilestoneWeatherCheckResponse {
  projectId: string;
  milestoneId: string;
  milestoneTitle: string;
  enforcementEnabled: boolean;
  configuredVariable: "precipitation_sum" | "rain_sum" | null;
  usedVariable: "precipitation_sum" | "rain_sum";
  configuredThresholdMm: number | null;
  gracePeriodHours: number | null;
  comparisonState: "threshold_exceeded" | "below_threshold" | "unavailable" | "unconfigured";
  weather: SiteWeatherPreviewResult;
}

/**
 * Queries real Open-Meteo data for a milestone's site on a chosen local date
 * (historical ERA5 reanalysis for past dates, recent forecast model inside the
 * ~6-day lag window, or upcoming forecast model for future dates).
 * Works safely in informational mode (`penalty_enforcement_enabled = false`)
 * without calculating penalties, executing deductions, or sending emails.
 */
export async function checkMilestoneSiteWeather(params: {
  actorId: string;
  projectId: string;
  milestoneId: string;
  assessmentDate?: string;
}): Promise<
  | { ok: true; data: MilestoneWeatherCheckResponse }
  | { ok: false; status: number; code: string; message: string }
> {
  const { actorId, projectId, milestoneId, assessmentDate } = params;

  const role = await verifyProjectRole(projectId, actorId, ["manager"]);
  if (!role) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can check site weather data.",
    };
  }

  const rate = await checkRateLimit({
    actorKey: actorId,
    endpoint: "POST:/api/manager/penalties/weather-check",
    limit: 30,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return rate.unavailable
      ? {
          ok: false,
          status: 503,
          code: "RATE_LIMIT_UNAVAILABLE",
          message: "Rate-limit check is temporarily unavailable. Please retry shortly.",
        }
      : {
          ok: false,
          status: 429,
          code: "RATE_LIMITED",
          message: "Too many weather lookup requests. Wait a moment and retry.",
        };
  }

  const admin = createAdminSupabaseClient();
  const [policyRes, milestoneRes] = await Promise.all([
    admin
      .from("project_policies")
      .select(
        "penalty_enforcement_enabled, rain_weather_variable, rain_threshold_mm, grace_period_hours"
      )
      .eq("project_id", projectId)
      .maybeSingle(),
    admin
      .from("milestones")
      .select("id, site_id, title, due_at")
      .eq("id", milestoneId)
      .eq("project_id", projectId)
      .maybeSingle(),
  ]);

  if (policyRes.error || milestoneRes.error) {
    const dbErr = policyRes.error ?? milestoneRes.error;
    const { isMissingObject, safeMessage } = sanitizeDatabaseError(
      dbErr,
      "Unable to load milestone or project weather settings right now."
    );
    return {
      ok: false,
      status: isMissingObject ? 503 : 500,
      code: isMissingObject ? "WORKSPACE_UNAVAILABLE" : "WEATHER_CHECK_LOAD_FAILED",
      message: safeMessage,
    };
  }

  if (!policyRes.data) {
    return {
      ok: false,
      status: 404,
      code: "POLICY_NOT_FOUND",
      message:
        "Delay and weather settings are not configured for this project yet. Open Project Settings to review and save them first.",
    };
  }

  if (!milestoneRes.data) {
    return {
      ok: false,
      status: 404,
      code: "MILESTONE_NOT_FOUND",
      message: "Milestone not found in this project.",
    };
  }

  const { data: siteRow } = await admin
    .from("sites")
    .select("timezone")
    .eq("id", milestoneRes.data.site_id)
    .maybeSingle();

  const siteTz = (siteRow?.timezone as string) || "UTC";
  const targetDate =
    assessmentDate && /^\d{4}-\d{2}-\d{2}$/.test(assessmentDate)
      ? assessmentDate
      : toLocalDateString(
          new Date(milestoneRes.data.due_at as string).getTime(),
          siteTz
        );

  const configuredVariable =
    (policyRes.data.rain_weather_variable as
      | "precipitation_sum"
      | "rain_sum"
      | null) ?? null;
  const usedVariable = configuredVariable ?? "precipitation_sum";
  const configuredThresholdMm =
    policyRes.data.rain_threshold_mm !== null &&
    policyRes.data.rain_threshold_mm !== undefined
      ? Number(policyRes.data.rain_threshold_mm)
      : null;

  const weather = await fetchSiteWeatherForDate({
    siteId: milestoneRes.data.site_id as string,
    localDate: targetDate,
    weatherVariable: usedVariable,
  });

  const comparisonState = classifyWeatherThreshold({
    rainfallMm: weather.rainfallMm,
    thresholdMm: configuredThresholdMm,
    fetchStatus: weather.fetchStatus,
  });

  return {
    ok: true,
    data: {
      projectId,
      milestoneId,
      milestoneTitle: milestoneRes.data.title as string,
      enforcementEnabled: Boolean(policyRes.data.penalty_enforcement_enabled),
      configuredVariable,
      usedVariable,
      configuredThresholdMm,
      gracePeriodHours:
        policyRes.data.grace_period_hours !== null &&
        policyRes.data.grace_period_hours !== undefined
          ? Number(policyRes.data.grace_period_hours)
          : null,
      comparisonState,
      weather,
    },
  };
}
