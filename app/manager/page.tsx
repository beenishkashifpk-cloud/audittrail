import { Suspense } from "react";
import type { Metadata } from "next";
import {
  ManagerDashboardClient,
  type DashboardAiInsightItem,
  type DashboardReviewCardItem,
  type DashboardWeatherSummary,
} from "@/components/manager/manager-dashboard-client";
import {
  AiIntelligenceCenter,
  type IntelligenceProjectOption,
  type IntelligenceTabId,
} from "@/components/manager/ai-intelligence-center";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import { aiAnalysisResultSchema } from "@/lib/domain/ai-evidence";
import { formatSubmissionCode } from "@/lib/domain/reviews";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  SubmissionReviewStatus,
} from "@/lib/domain/types";
import {
  getProjectIntelligenceBrief,
  getWeeklyProjectReport,
} from "@/lib/server/ai-intelligence";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "Manager Dashboard",
};

function DashboardFallback() {
  return <ManagerContentSkeleton variant="dashboard" />;
}

async function ManagerDashboardLoader({
  requestedProjectId,
  requestedIntelTab,
}: {
  requestedProjectId?: string | null;
  requestedIntelTab?: IntelligenceTabId;
}) {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));
  const isAdmin = ctx.profile?.account_role === "admin";

  // Require actual Manager membership (or explicit admin account_role)
  if (!rolesSet.has("manager") && !isAdmin) {
    const returnHref = rolesSet.has("worker")
      ? "/worker"
      : rolesSet.has("client")
      ? "/client"
      : "/welcome";
    const returnLabel =
      memberships.length === 0
        ? "Go to Account Status"
        : rolesSet.has("worker")
        ? "Go to Worker Workspace"
        : "Go to Client Portal";
    return (
      <UnauthorizedState
        title="Manager Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned to a project yet. Ask a Project Manager or administrator to invite you."
            : "Your account does not have Manager access. Return to your assigned workspace to continue."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const managerProjectIds = memberships
    .filter((m) => m.role === "manager")
    .map((m) => m.project_id);

  const supabase = await getRequestSupabaseClient();
  const showAiInsights = isAiEvidenceFeatureActive();

  const [
    projectsRes,
    sitesRes,
    milestonesRes,
    submissionsRes,
    historyRes,
    reviewCardsRes,
    aiInsightsRes,
    assessmentsRes,
    policiesRes,
  ] =
    managerProjectIds.length > 0
      ? await Promise.all([
          supabase
            .from("projects")
            .select("id, name, code, status")
            .in("id", managerProjectIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("sites")
            .select("id, project_id, name, radius_meters")
            .in("project_id", managerProjectIds),
          supabase
            .from("milestones")
            .select("id, project_id, site_id, title, due_at, status")
            .in("project_id", managerProjectIds)
            .order("due_at", { ascending: true }),
          // Fetch only automated check columns needed for the "Items to Check" summary
          supabase
            .from("submissions")
            .select("location_status, duplicate_status")
            .in("project_id", managerProjectIds),
          supabase
            .from("milestone_status_history")
            .select("id, milestone_id, old_status, new_status, actor_id, created_at")
            .in("project_id", managerProjectIds)
            .order("created_at", { ascending: false })
            .limit(8),
          supabase
            .from("submissions")
            .select(
              "id, project_id, milestone_id, worker_id, attempt_number, received_at, distance_from_site_meters, location_status, duplicate_status, review_status"
            )
            .in("project_id", managerProjectIds)
            .in("review_status", ["pending_review", "rejected", "approved"])
            .order("received_at", { ascending: false })
            .limit(20),
          showAiInsights
            ? supabase
                .from("ai_evidence_analyses")
                .select(
                  "id, submission_id, project_id, milestone_id, status, result, created_at"
                )
                .in("project_id", managerProjectIds)
                .eq("is_current", true)
                .eq("status", "completed")
                .order("created_at", { ascending: false })
                .limit(3)
            : Promise.resolve({ data: [], error: null }),
          supabase
            .from("penalty_assessments")
            .select("id, status, rain_exempt_days")
            .in("project_id", managerProjectIds),
          supabase
            .from("project_policies")
            .select("project_id, penalty_enforcement_enabled")
            .in("project_id", managerProjectIds),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];

  const loadErrors = {
    projects: Boolean(projectsRes.error),
    sites: Boolean(sitesRes.error),
    milestones: Boolean(milestonesRes.error),
    submissions: Boolean(submissionsRes.error || reviewCardsRes.error),
    history: Boolean(historyRes.error),
  };
  const loadError = Object.values(loadErrors).some(Boolean);
  if (loadError) {
    console.error("[manager-dashboard:LOAD_FAILED]", loadErrors);
  }

  const projectsList = projectsRes.data ?? [];
  const sitesList = sitesRes.data ?? [];
  const milestonesList = milestonesRes.data ?? [];
  const submissionsList = submissionsRes.data ?? [];
  const historyList = historyRes.data ?? [];
  const reviewCardsRaw = reviewCardsRes.data ?? [];
  const aiInsightsRaw = aiInsightsRes.error ? [] : (aiInsightsRes.data ?? []);
  const assessmentsList = assessmentsRes.error ? [] : (assessmentsRes.data ?? []);
  const policiesList = policiesRes.error ? [] : (policiesRes.data ?? []);

  // Sort pending_review submissions first, then latest received_at, capped at 3 cards
  const prioritizedReviews = [...reviewCardsRaw]
    .sort((a, b) => {
      const aPending = a.review_status === "pending_review" ? 0 : 1;
      const bPending = b.review_status === "pending_review" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return (
        new Date(String(b.received_at)).getTime() -
        new Date(String(a.received_at)).getTime()
      );
    })
    .slice(0, 3);

  // Resolve actor/worker names only for other team members (current user renders as "You" in activity)
  const profileIdsToLookup = Array.from(
    new Set([
      ...historyList
        .map((h) => h.actor_id as string)
        .filter((id) => Boolean(id) && id !== ctx.userId),
      ...prioritizedReviews
        .map((s) => s.worker_id as string)
        .filter((id) => Boolean(id) && id !== ctx.userId),
    ])
  );
  const { data: profiles } =
    profileIdsToLookup.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", profileIdsToLookup)
      : { data: [] };

  const currentUserDisplayName =
    ctx.profile?.full_name ?? ctx.email.split("@")[0];
  const nameById = new Map(
    (profiles ?? []).map((p) => [p.id as string, p.full_name as string])
  );
  const projectById = new Map(
    projectsList.map((p) => [p.id as string, p.name as string])
  );
  const siteById = new Map(
    sitesList.map((s) => [
      s.id as string,
      {
        name: (s.name as string) ?? "Site",
        radiusMeters:
          typeof s.radius_meters === "number" ? s.radius_meters : null,
      },
    ])
  );
  const milestoneById = new Map(milestonesList.map((m) => [m.id as string, m]));

  const siteCountByProject = new Map<string, number>();
  for (const s of sitesList) {
    siteCountByProject.set(
      s.project_id as string,
      (siteCountByProject.get(s.project_id as string) ?? 0) + 1
    );
  }

  const activeProjectsList = projectsList.filter((p) => p.status === "active");
  const projectProgressItems = activeProjectsList.slice(0, 6).map((p) => {
    const pm = milestonesList.filter((m) => m.project_id === p.id);
    const openMilestones = pm.filter((m) => m.status !== "approved");
    return {
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      status: "active" as const,
      siteCount: siteCountByProject.get(p.id as string) ?? 0,
      totalMilestones: pm.length,
      completedMilestones: pm.filter((m) => m.status === "approved").length,
      pendingReviewCount: pm.filter((m) => m.status === "submitted").length,
      nextDueAt:
        openMilestones.length > 0
          ? (openMilestones[0].due_at as string)
          : null,
    };
  });

  // Combine location and photo-check issues (both "failed" and "needs_review")
  // into a single "Items to Check" count without labeling flags as fraud.
  let itemsToCheck = 0;
  let hasFailedChecks = false;
  for (const s of submissionsList) {
    const verificationStatus = deriveSystemVerificationStatus({
      locationStatus: s.location_status as LocationStatus,
      duplicateStatus: s.duplicate_status as DuplicateStatus,
    });
    if (verificationStatus !== "passed") {
      itemsToCheck += 1;
      if (verificationStatus === "failed") {
        hasFailedChecks = true;
      }
    }
  }

  const metrics = {
    needsReview: milestonesList.filter((m) => m.status === "submitted").length,
    itemsToCheck,
    hasFailedChecks,
    approvedSubmissions: milestonesList.filter((m) => m.status === "approved")
      .length,
    activeProjects: activeProjectsList.length,
  };

  const reviewItems: DashboardReviewCardItem[] = prioritizedReviews.map((s) => {
    const milestone = milestoneById.get(s.milestone_id as string);
    const siteInfo = milestone?.site_id
      ? siteById.get(milestone.site_id as string)
      : undefined;
    const locationStatus = s.location_status as LocationStatus;
    const duplicateStatus = s.duplicate_status as DuplicateStatus;
    const workerId = s.worker_id as string;

    return {
      id: s.id as string,
      shortCode: formatSubmissionCode(s.id as string),
      projectId: s.project_id as string,
      projectName: projectById.get(s.project_id as string) ?? "Project",
      siteName: siteInfo?.name ?? "Assigned site",
      siteRadiusMeters: siteInfo?.radiusMeters ?? null,
      milestoneTitle: (milestone?.title as string) ?? "Milestone",
      workerName:
        workerId === ctx.userId
          ? currentUserDisplayName
          : nameById.get(workerId) ?? "Assigned worker",
      attemptNumber: Number(s.attempt_number ?? 1),
      receivedAt: s.received_at as string,
      distanceFromSiteMeters:
        typeof s.distance_from_site_meters === "number"
          ? s.distance_from_site_meters
          : null,
      locationStatus,
      duplicateStatus,
      systemVerificationStatus: deriveSystemVerificationStatus({
        locationStatus,
        duplicateStatus,
      }),
      reviewStatus: s.review_status as SubmissionReviewStatus,
    };
  });

  const aiInsights: DashboardAiInsightItem[] = aiInsightsRaw
    .map((row) => {
      const parsed =
        row.result && typeof row.result === "object"
          ? aiAnalysisResultSchema.safeParse(row.result)
          : null;
      if (!parsed?.success) return null;
      const milestone = milestoneById.get(row.milestone_id as string);
      return {
        id: row.id as string,
        submissionId: row.submission_id as string,
        projectName: projectById.get(row.project_id as string) ?? "Project",
        milestoneTitle: (milestone?.title as string) ?? "Milestone",
        milestoneMatch: parsed.data.milestone_match,
        imageQuality: parsed.data.image_quality,
        explanation: parsed.data.explanation,
        createdAt: row.created_at as string,
      };
    })
    .filter((item): item is DashboardAiInsightItem => item !== null)
    .slice(0, 2);

  const weatherSummary: DashboardWeatherSummary = {
    evaluatedCount: assessmentsList.length,
    rainExemptDays: assessmentsList.reduce(
      (sum, row) =>
        sum + (typeof row.rain_exempt_days === "number" ? row.rain_exempt_days : 0),
      0
    ),
    awaitingReviewCount: assessmentsList.filter(
      (row) => row.status === "manual_review_required"
    ).length,
    lateFeeEnabledProjects: policiesList.filter(
      (row) => row.penalty_enforcement_enabled === true
    ).length,
  };

  // Pure deadline list: excludes completed (approved) milestones only.
  // Deadline status ("Overdue" / "Due Soon" / "Upcoming") is classified purely from due_at.
  const milestonesNeedingAttention = milestonesList
    .filter((m) => m.status !== "approved")
    .slice(0, 6)
    .map((m) => ({
      id: m.id as string,
      projectId: m.project_id as string,
      projectName: projectById.get(m.project_id as string) ?? "Project",
      title: m.title as string,
      dueAt: m.due_at as string,
    }));

  const recentActivity = historyList.map((h) => ({
    id: h.id as string,
    milestoneTitle:
      (milestoneById.get(h.milestone_id as string)?.title as string) ??
      "Milestone",
    oldStatus: (h.old_status as string | null) ?? null,
    newStatus: h.new_status as string,
    actorName: nameById.get(h.actor_id as string) ?? "Team member",
    isCurrentUser: h.actor_id === ctx.userId,
    createdAt: h.created_at as string,
  }));

  const roleLabels = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );
  const authorizedRoles = isAdmin
    ? ["Admin", ...roleLabels.filter((r) => r !== "Admin")]
    : roleLabels.length > 0
    ? roleLabels
    : ["Manager"];

  const initialScopedProjectId =
    requestedProjectId && managerProjectIds.includes(requestedProjectId)
      ? requestedProjectId
      : null;

  const intelligenceProjects: IntelligenceProjectOption[] = projectsList.map(
    (p) => ({
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
    })
  );

  const intelligenceSlot = showAiInsights ? (
    <Suspense fallback={<IntelligenceCenterSkeleton />}>
      <ManagerIntelligenceSlot
        userId={ctx.userId}
        projects={intelligenceProjects}
        initialProjectId={initialScopedProjectId}
        initialTab={requestedIntelTab ?? "brief"}
      />
    </Suspense>
  ) : undefined;

  return (
    <ManagerDashboardClient
      userName={currentUserDisplayName}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      metrics={metrics}
      projects={projectProgressItems}
      intelligenceProjects={intelligenceProjects}
      initialIntelligenceProjectId={initialScopedProjectId}
      initialIntelligenceTab={requestedIntelTab}
      intelligenceSlot={intelligenceSlot}
      hasAnyProjects={projectsList.length > 0}
      reviewItems={reviewItems}
      aiInsights={aiInsights}
      showAiInsights={showAiInsights}
      weatherSummary={weatherSummary}
      milestonesNeedingAttention={milestonesNeedingAttention}
      recentActivity={recentActivity}
      loadErrors={loadErrors}
    />
  );
}

function IntelligenceCenterSkeleton() {
  return (
    <section
      aria-label="Loading AI Intelligence Center"
      className="manager-section-panel manager-no-print"
    >
      <div className="manager-section-header flex items-center justify-between gap-3 px-5 py-3">
        <div className="h-5 w-48 animate-pulse rounded bg-[#E2E8F0]" />
        <div className="h-8 w-36 animate-pulse rounded-lg bg-[#E2E8F0]" />
      </div>
      <div className="space-y-3 p-5">
        <div className="h-4 w-3/4 animate-pulse rounded bg-[#EDF2F7]" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-[#EDF2F7]" />
        <div className="h-24 w-full animate-pulse rounded-lg bg-[#F8FAFC]" />
      </div>
    </section>
  );
}

async function ManagerIntelligenceSlot({
  userId,
  projects,
  initialProjectId,
  initialTab,
}: {
  userId: string;
  projects: IntelligenceProjectOption[];
  initialProjectId: string | null;
  initialTab: IntelligenceTabId;
}) {
  const [initialBriefRes, initialWeeklyRes] = await Promise.all([
    getProjectIntelligenceBrief({
      userId,
      projectId: initialProjectId,
    }),
    getWeeklyProjectReport({
      userId,
      projectId: initialProjectId,
    }),
  ]);

  if (!initialBriefRes.ok || !initialWeeklyRes.ok) {
    return null;
  }

  return (
    <AiIntelligenceCenter
      projects={projects}
      initialProjectId={initialProjectId}
      initialTab={initialTab}
      initialBrief={initialBriefRes.data}
      initialWeeklyReport={initialWeeklyRes.data}
    />
  );
}

export default async function ManagerDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ projectId?: string; tab?: string }>;
}) {
  const sp = searchParams ? await searchParams : undefined;
  const tabParam: IntelligenceTabId =
    sp?.tab === "assistant"
      ? "assistant"
      : sp?.tab === "weekly"
      ? "weekly"
      : "brief";
  return (
    <Suspense fallback={<DashboardFallback />}>
      <ManagerDashboardLoader
        requestedProjectId={sp?.projectId ?? null}
        requestedIntelTab={tabParam}
      />
    </Suspense>
  );
}
