import { Suspense } from "react";
import type { Metadata } from "next";
import { ManagerDashboardClient } from "@/components/manager/manager-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Manager Dashboard",
};

function DashboardFallback() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200/80 bg-surface" />
        <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

async function ManagerDashboardLoader() {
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
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Your account is scoped to non-manager project roles and cannot access internal Manager review queues."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const managerProjectIds = memberships
    .filter((m) => m.role === "manager")
    .map((m) => m.project_id);

  const supabase = await createServerSupabaseClient();

  const [projectsRes, sitesRes, milestonesRes, submissionsRes, historyRes] =
    managerProjectIds.length > 0
      ? await Promise.all([
          supabase
            .from("projects")
            .select("id, name, code, status")
            .in("id", managerProjectIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("sites")
            .select("id, project_id, name")
            .in("project_id", managerProjectIds),
          supabase
            .from("milestones")
            .select("id, project_id, site_id, title, due_at, status")
            .in("project_id", managerProjectIds)
            .order("due_at", { ascending: true }),
          supabase
            .from("submissions")
            .select(
              "id, project_id, milestone_id, worker_id, location_status, distance_from_site_meters, duplicate_status, review_status, received_at"
            )
            .in("project_id", managerProjectIds)
            .order("received_at", { ascending: false })
            .limit(30),
          supabase
            .from("milestone_status_history")
            .select("id, milestone_id, old_status, new_status, actor_id, created_at")
            .in("project_id", managerProjectIds)
            .order("created_at", { ascending: false })
            .limit(10),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];

  const loadError = Boolean(
    projectsRes.error ||
      sitesRes.error ||
      milestonesRes.error ||
      submissionsRes.error ||
      historyRes.error
  );
  if (loadError) {
    console.error("[manager-dashboard:LOAD_FAILED]", {
      projects: Boolean(projectsRes.error),
      sites: Boolean(sitesRes.error),
      milestones: Boolean(milestonesRes.error),
      submissions: Boolean(submissionsRes.error),
      history: Boolean(historyRes.error),
    });
  }

  const projectsList = projectsRes.data ?? [];
  const sitesList = sitesRes.data ?? [];
  const milestonesList = milestonesRes.data ?? [];
  const submissionsList = submissionsRes.data ?? [];
  const historyList = historyRes.data ?? [];

  // Resolve actor/worker display names safely via RLS-scoped profiles query
  const userIds = Array.from(
    new Set([
      ...submissionsList.map((s) => s.worker_id as string),
      ...historyList.map((h) => h.actor_id as string),
    ])
  );
  const { data: profiles } =
    userIds.length > 0
      ? await supabase.from("profiles").select("id, full_name").in("id", userIds)
      : { data: [] };

  const nameById = new Map(
    (profiles ?? []).map((p) => [p.id as string, p.full_name as string])
  );
  const projectById = new Map(projectsList.map((p) => [p.id as string, p.name as string]));
  const siteById = new Map(sitesList.map((s) => [s.id as string, s.name as string]));
  const milestoneById = new Map(milestonesList.map((m) => [m.id as string, m]));

  const siteCountByProject = new Map<string, number>();
  for (const s of sitesList) {
    siteCountByProject.set(
      s.project_id,
      (siteCountByProject.get(s.project_id) ?? 0) + 1
    );
  }

  const projectItems = projectsList.map((p) => {
    const pm = milestonesList.filter((m) => m.project_id === p.id);
    return {
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      status: p.status as string,
      siteCount: siteCountByProject.get(p.id) ?? 0,
      totalMilestones: pm.length,
      approvedMilestones: pm.filter((m) => m.status === "approved").length,
    };
  });

  const queueItems = submissionsList.map((s) => {
    const milestone = milestoneById.get(s.milestone_id);
    const verificationStatus = deriveSystemVerificationStatus({
      locationStatus: s.location_status as LocationStatus,
      duplicateStatus: s.duplicate_status as DuplicateStatus,
    });
    const detail =
      s.duplicate_status === "exact_match"
        ? "Exact duplicate"
        : s.duplicate_status === "similar_match"
        ? "Similar photo"
        : s.distance_from_site_meters !== null
        ? `Location ${Math.round(Number(s.distance_from_site_meters))}m`
        : s.location_status;

    return {
      submissionId: s.id as string,
      milestoneId: s.milestone_id as string,
      projectId: s.project_id as string,
      milestoneTitle: (milestone?.title as string) ?? "Milestone",
      siteName: milestone ? siteById.get(milestone.site_id) ?? "Site" : "Site",
      workerName: nameById.get(s.worker_id) ?? "Assigned Worker",
      verificationStatus,
      verificationDetail: detail,
      reviewStatus: ((milestone?.status as MilestoneStatus) ?? "submitted"),
      receivedAt: s.received_at as string,
    };
  });

  const metrics = {
    pendingReviews: milestonesList.filter((m) => m.status === "submitted").length,
    verificationFailures: queueItems.filter(
      (q) => q.verificationStatus === "failed"
    ).length,
    similarityFlags: submissionsList.filter(
      (s) => s.duplicate_status === "similar_match"
    ).length,
    approvedEvidence: milestonesList.filter((m) => m.status === "approved").length,
    activeProjects: projectsList.filter((p) => p.status === "active").length,
    totalSites: sitesList.length,
  };

  const upcomingDeadlines = milestonesList
    .filter((m) => m.status !== "approved")
    .slice(0, 6)
    .map((m) => ({
      id: m.id as string,
      projectId: m.project_id as string,
      projectName: projectById.get(m.project_id) ?? "Project",
      siteName: siteById.get(m.site_id) ?? "Site",
      title: m.title as string,
      dueAt: m.due_at as string,
      status: m.status as MilestoneStatus,
    }));

  const recentActivity = historyList.map((h) => ({
    id: h.id as string,
    milestoneTitle:
      (milestoneById.get(h.milestone_id)?.title as string) ?? "Milestone",
    oldStatus: (h.old_status as string | null) ?? null,
    newStatus: h.new_status as string,
    actorName: nameById.get(h.actor_id) ?? "Team Member",
    createdAt: h.created_at as string,
  }));

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

  return (
    <ManagerDashboardClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      metrics={metrics}
      projects={projectItems}
      upcomingDeadlines={upcomingDeadlines}
      recentActivity={recentActivity}
      queueItems={queueItems}
      loadError={loadError}
    />
  );
}

export default function ManagerDashboardPage() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <ManagerDashboardLoader />
    </Suspense>
  );
}
