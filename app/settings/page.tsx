import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientLayoutProvider, ClientShell } from "@/components/layout/client-shell";
import { ManagerShell } from "@/components/layout/manager-shell";
import { WorkerLayoutProvider, WorkerShell } from "@/components/layout/worker-shell";
import { SettingsClient } from "@/components/settings/settings-client";
import { CardSkeleton } from "@/components/ui";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import type { ProjectRole } from "@/lib/domain/types";
import { isSupabasePublicEnvConfigured } from "@/lib/env";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getManagerPendingReviewCount } from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Profile & Account",
};

async function SettingsLoader({
  searchParams,
}: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  const [ctx, params] = await Promise.all([
    requireAuthenticatedPage(),
    searchParams,
  ]);
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));
  const isManagerOrAdmin =
    rolesSet.has("manager") || ctx.profile?.account_role === "admin";
  const isWorkerOnlyShell = !isManagerOrAdmin && rolesSet.has("worker");
  const isClientOnlyShell =
    !isManagerOrAdmin && !isWorkerOnlyShell && rolesSet.has("client");

  const defaultWorkspace = resolveWorkspaceForMemberships(
    memberships,
    ctx.profile?.account_role
  );
  const supabaseConfigured = isSupabasePublicEnvConfigured();

  const projectIds = memberships.map((m) => m.project_id);
  const supabase = await getRequestSupabaseClient();
  const [{ data: projects, error: projectsError }, pendingReviewCount] =
    await Promise.all([
      projectIds.length > 0
        ? supabase.from("projects").select("id, name").in("id", projectIds)
        : Promise.resolve({ data: [], error: null }),
      isManagerOrAdmin
        ? getManagerPendingReviewCount(ctx.userId)
        : Promise.resolve(0),
    ]);

  if (projectsError) {
    console.error("[settings:PROJECTS_LOAD_FAILED]", projectsError);
  }

  const projectNameMap = new Map(
    (projects ?? []).map((p) => [p.id as string, p.name as string])
  );

  const settingsContent = (
    <SettingsClient
      initialFullName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      email={ctx.email}
      accountRole={ctx.profile?.account_role ?? "member"}
      memberships={memberships.map((m) => ({
        projectId: m.project_id,
        projectName: projectNameMap.get(m.project_id) ?? "Project",
        role: m.role as ProjectRole,
      }))}
      projectLoadWarning={Boolean(projectsError)}
      defaultWorkspace={defaultWorkspace}
      recoveryMode={params.recovery === "1"}
      supabaseConfigured={supabaseConfigured}
      inManagerShell={isManagerOrAdmin}
      inWorkerShell={isWorkerOnlyShell}
      inClientShell={isClientOnlyShell}
    />
  );

  if (isManagerOrAdmin) {
    const roleLabels = Array.from(rolesSet).map(
      (r) => r[0].toUpperCase() + r.slice(1)
    );
    const isAdmin = ctx.profile?.account_role === "admin";
    const authorizedRoles = isAdmin
      ? ["Admin", ...roleLabels.filter((r) => r !== "Admin")]
      : roleLabels.length > 0
      ? roleLabels
      : ["Manager"];

    return (
      <ManagerShell
        pageTitle="Profile & Account"
        userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
        userEmail={ctx.email}
        authorizedRoles={authorizedRoles}
        pendingReviewCount={pendingReviewCount}
      >
        {settingsContent}
      </ManagerShell>
    );
  }

  if (isWorkerOnlyShell) {
    const roleLabels = Array.from(rolesSet).map(
      (r) => r[0].toUpperCase() + r.slice(1)
    );

    return (
      <WorkerLayoutProvider>
        <WorkerShell
          pageTitle="Profile"
          backHref="/worker"
          userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
          userEmail={ctx.email}
          authorizedRoles={roleLabels.length > 0 ? roleLabels : ["Worker"]}
        >
          {settingsContent}
        </WorkerShell>
      </WorkerLayoutProvider>
    );
  }

  if (isClientOnlyShell) {
    const roleLabels = Array.from(rolesSet).map(
      (r) => r[0].toUpperCase() + r.slice(1)
    );

    return (
      <ClientLayoutProvider>
        <ClientShell
          userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
          userEmail={ctx.email}
          authorizedRoles={roleLabels.length > 0 ? roleLabels : ["Client"]}
        >
          {settingsContent}
        </ClientShell>
      </ClientLayoutProvider>
    );
  }

  return settingsContent;
}

export default function SettingsPage(props: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="min-h-screen bg-canvas"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <span className="sr-only">Loading account settings…</span>
          <header className="border-b border-[#2C4E6E] bg-[#102A43]">
            <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
              <div className="h-5 w-28 animate-pulse rounded bg-[#1B3A57]" />
              <div className="h-8 w-24 animate-pulse rounded-lg bg-[#1B3A57]" />
            </div>
          </header>
          <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
            <div className="space-y-2">
              <div className="h-7 w-48 animate-pulse rounded bg-subtle" />
              <div className="h-4 w-72 max-w-full animate-pulse rounded bg-subtle" />
            </div>
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        </div>
      }
    >
      <SettingsLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
