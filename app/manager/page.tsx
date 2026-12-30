import { Suspense } from "react";
import type { Metadata } from "next";
import { ManagerDashboardClient } from "@/components/manager/manager-dashboard-client";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type { DuplicateStatus, LocationStatus } from "@/lib/domain/types";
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
            .select("id, project_id")
            .in("project_id", managerProjectIds),
          supabase
            .from("milestones")
            .select("id, project_id, title, due_at, status")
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
        ])
      : [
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
    submissions: Boolean(submissionsRes.error),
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

  // Resolve actor names only for other team members (current user renders as "You")
  const otherActorIds = Array.from(
    new Set(
      historyList
        .map((h) => h.actor_id as string)
        .filter((id) => Boolean(id) && id !== ctx.userId)
    )
  );
  const { data: profiles } =
    otherActorIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", otherActorIds)
      : { data: [] };

  const nameById = new Map(
    (profiles ?? []).map((p) => [p.id as string, p.full_name as string])
  );
  const projectById = new Map(
    projectsList.map((p) => [p.id as string, p.name as string])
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
    return {
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      siteCount: siteCountByProject.get(p.id as string) ?? 0,
      totalMilestones: pm.length,
      completedMilestones: pm.filter((m) => m.status === "approved").length,
    };
  });

  // Combine location and photo-check issues (both "failed" and "needs_review")
  // into a single "Items to Check" count without labeling flags as fraud.
  const itemsToCheck = submissionsList.filter((s) => {
    const verificationStatus = deriveSystemVerificationStatus({
      locationStatus: s.location_status as LocationStatus,
      duplicateStatus: s.duplicate_status as DuplicateStatus,
    });
    return verificationStatus !== "passed";
  }).length;

  const metrics = {
    needsReview: milestonesList.filter((m) => m.status === "submitted").length,
    itemsToCheck,
    approvedSubmissions: milestonesList.filter((m) => m.status === "approved")
      .length,
    activeProjects: activeProjectsList.length,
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

  return (
    <ManagerDashboardClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      metrics={metrics}
      projects={projectProgressItems}
      hasAnyProjects={projectsList.length > 0}
      milestonesNeedingAttention={milestonesNeedingAttention}
      recentActivity={recentActivity}
      loadErrors={loadErrors}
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
