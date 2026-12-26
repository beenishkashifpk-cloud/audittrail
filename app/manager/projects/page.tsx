import { Suspense } from "react";
import type { Metadata } from "next";
import { ProjectsListClient } from "@/components/manager/projects-list-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Projects & Sites",
};

function ProjectsFallback() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200/80 bg-surface" />
        <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-4 p-4 sm:p-6 md:grid-cols-2 lg:grid-cols-3">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

async function ProjectsListLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));
  const isAdmin = ctx.profile?.account_role === "admin";

  if (!rolesSet.has("manager") && !isAdmin) {
    const returnHref = rolesSet.has("worker")
      ? "/worker"
      : rolesSet.has("client")
      ? "/client"
      : "/welcome";
    const returnLabel =
      memberships.length === 0
        ? "Go to Account Status"
        : "Return to Your Workspace";
    return (
      <UnauthorizedState
        title="Manager Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned to a project yet. Ask a Project Manager or administrator to invite you."
            : "Only Project Managers can create and manage projects, sites, and milestones."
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
  const [projectsRes, sitesRes, milestonesRes] =
    managerProjectIds.length > 0
      ? await Promise.all([
          supabase
            .from("projects")
            .select("id, name, code, description, status, created_at")
            .in("id", managerProjectIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("sites")
            .select("id, project_id")
            .in("project_id", managerProjectIds),
          supabase
            .from("milestones")
            .select("id, project_id, status, due_at")
            .in("project_id", managerProjectIds)
            .order("due_at", { ascending: true }),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];

  const loadError = Boolean(
    projectsRes.error || sitesRes.error || milestonesRes.error
  );
  if (loadError) {
    console.error("[manager-projects:LOAD_FAILED]", {
      projects: Boolean(projectsRes.error),
      sites: Boolean(sitesRes.error),
      milestones: Boolean(milestonesRes.error),
    });
  }

  const sites = sitesRes.data ?? [];
  const milestones = milestonesRes.data ?? [];
  const pendingReviewCount = milestones.filter(
    (m) => m.status === "submitted"
  ).length;

  const summaries = (projectsRes.data ?? []).map((p) => {
    const pm = milestones.filter((m) => m.project_id === p.id);
    const nextOpen = pm.find((m) => m.status !== "approved");
    return {
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      description: (p.description as string | null) ?? null,
      status: p.status as "active" | "completed" | "archived",
      siteCount: sites.filter((s) => s.project_id === p.id).length,
      milestoneCount: pm.length,
      approvedCount: pm.filter((m) => m.status === "approved").length,
      pendingCount: pm.filter((m) => m.status === "submitted").length,
      nextDueAt: (nextOpen?.due_at as string | undefined) ?? null,
      createdAt: p.created_at as string,
    };
  });

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

  return (
    <ProjectsListClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      projects={summaries}
      loadError={loadError}
    />
  );
}

export default function ManagerProjectsPage() {
  return (
    <Suspense fallback={<ProjectsFallback />}>
      <ProjectsListLoader />
    </Suspense>
  );
}
