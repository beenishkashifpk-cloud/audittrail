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
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Only project managers can create and configure projects, sites, and milestones."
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
            .select("id, project_id, status")
            .in("project_id", managerProjectIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];

  const sites = sitesRes.data ?? [];
  const milestones = milestonesRes.data ?? [];

  const summaries = (projectsRes.data ?? []).map((p) => {
    const pm = milestones.filter((m) => m.project_id === p.id);
    return {
      id: p.id as string,
      name: p.name as string,
      code: (p.code as string | null) ?? null,
      description: (p.description as string | null) ?? null,
      status: p.status as "active" | "completed" | "archived",
      siteCount: sites.filter((s) => s.project_id === p.id).length,
      milestoneCount: pm.length,
      approvedCount: pm.filter((m) => m.status === "approved").length,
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
      projects={summaries}
    />
  );
}

export default function ManagerProjectsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-4 p-6 md:grid-cols-3">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      }
    >
      <ProjectsListLoader />
    </Suspense>
  );
}
