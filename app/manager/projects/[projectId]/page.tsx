import { Suspense } from "react";
import type { Metadata } from "next";
import { z } from "zod";
import { ProjectWorkspaceClient } from "@/components/manager/project-workspace-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import type {
  Milestone,
  Project,
  ProjectPolicy,
  ProjectRole,
  Site,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
  verifyProjectRole,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Project Workspace",
};

const uuidSchema = z.string().uuid();

function WorkspaceFallback() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200/80 bg-surface" />
        <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6">
          <CardSkeleton />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CardSkeleton />
            </div>
            <div className="lg:col-span-5">
              <CardSkeleton />
            </div>
          </div>
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

async function ProjectWorkspaceLoader({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const { projectId } = await params;

  if (!uuidSchema.safeParse(projectId).success) {
    return (
      <UnauthorizedState
        title="Project Not Found"
        description="That project link is not valid."
        returnHref="/manager/projects"
        returnLabel="Back to Projects"
      />
    );
  }

  const role = await verifyProjectRole(projectId, ctx.userId, ["manager"]);
  if (!role) {
    return (
      <UnauthorizedState
        title="You don't have access to this project"
        description="Only Managers assigned to this project can edit its sites, milestones, team members, and settings."
        returnHref="/manager/projects"
        returnLabel="Back to Your Projects"
      />
    );
  }

  const memberships = await getUserProjectMemberships(ctx.userId);
  const authorizedRoles = Array.from(new Set(memberships.map((m) => m.role))).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  const supabase = await createServerSupabaseClient();
  const [projectRes, policyRes, sitesRes, milestonesRes, membersRes, assignmentsRes] =
    await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).single(),
      supabase
        .from("project_policies")
        .select("*")
        .eq("project_id", projectId)
        .maybeSingle(),
      supabase.rpc("get_project_sites", { p_project_id: projectId }),
      supabase
        .from("milestones")
        .select("*")
        .eq("project_id", projectId)
        .order("due_at", { ascending: true }),
      supabase
        .from("project_members")
        .select("id, user_id, role")
        .eq("project_id", projectId)
        .order("created_at", { ascending: true }),
      supabase
        .from("milestone_assignments")
        .select("id, milestone_id, worker_id")
        .eq("project_id", projectId)
        .eq("status", "active"),
    ]);

  if (projectRes.error || !projectRes.data) {
    return (
      <UnauthorizedState
        title="Project Unavailable"
        description="This project could not be loaded or no longer exists."
        returnHref="/manager/projects"
        returnLabel="Back to Projects"
      />
    );
  }

  const loadError = Boolean(
    policyRes.error ||
      sitesRes.error ||
      milestonesRes.error ||
      membersRes.error ||
      assignmentsRes.error
  );
  if (loadError) {
    console.error("[manager-project-workspace:LOAD_FAILED]", {
      policy: Boolean(policyRes.error),
      sites: Boolean(sitesRes.error),
      milestones: Boolean(milestonesRes.error),
      members: Boolean(membersRes.error),
      assignments: Boolean(assignmentsRes.error),
    });
  }

  const memberIds = (membersRes.data ?? []).map((m) => m.user_id as string);
  const { data: profiles } =
    memberIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name, email")
          .in("id", memberIds)
      : { data: [] };

  const profileMap = new Map(
    (profiles ?? []).map((p) => [
      p.id as string,
      { fullName: p.full_name as string, email: p.email as string },
    ])
  );

  const formattedMembers = (membersRes.data ?? []).map((m) => {
    const info = profileMap.get(m.user_id as string);
    return {
      id: m.id as string,
      userId: m.user_id as string,
      role: m.role as ProjectRole,
      fullName: info?.fullName ?? "Project Member",
      email: info?.email ?? "",
    };
  });

  const formattedAssignments = (assignmentsRes.data ?? []).map((a) => ({
    id: a.id as string,
    milestoneId: a.milestone_id as string,
    workerId: a.worker_id as string,
  }));

  const milestonesData = (milestonesRes.data as Milestone[]) ?? [];
  const pendingReviewCount = milestonesData.filter(
    (m) => m.status === "submitted"
  ).length;

  return (
    <ProjectWorkspaceClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      currentUserId={ctx.userId}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      project={projectRes.data as Project}
      policy={(policyRes.data as ProjectPolicy | null) ?? null}
      sites={(sitesRes.data as Site[]) ?? []}
      milestones={milestonesData}
      members={formattedMembers}
      assignments={formattedAssignments}
      loadError={loadError}
    />
  );
}

export default function ProjectWorkspacePage(props: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <Suspense fallback={<WorkspaceFallback />}>
      <ProjectWorkspaceLoader params={props.params} />
    </Suspense>
  );
}
