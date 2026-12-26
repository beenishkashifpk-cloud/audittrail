import { Suspense } from "react";
import type { Metadata } from "next";
import { SettingsClient } from "@/components/settings/settings-client";
import { CardSkeleton } from "@/components/ui";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import type { ProjectRole } from "@/lib/domain/types";
import { isSupabasePublicEnvConfigured } from "@/lib/env";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Account & Settings",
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
  const defaultWorkspace = resolveWorkspaceForMemberships(
    memberships,
    ctx.profile?.account_role
  );
  const supabaseConfigured = isSupabasePublicEnvConfigured();

  const projectIds = memberships.map((m) => m.project_id);
  const supabase = await createServerSupabaseClient();
  const { data: projects, error: projectsError } =
    projectIds.length > 0
      ? await supabase.from("projects").select("id, name").in("id", projectIds)
      : { data: [], error: null };

  if (projectsError) {
    console.error("[settings:PROJECTS_LOAD_FAILED]", projectsError);
  }

  const projectNameMap = new Map(
    (projects ?? []).map((p) => [p.id as string, p.name as string])
  );

  return (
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
    />
  );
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
          <header className="border-b border-border bg-surface">
            <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
              <div className="h-5 w-28 animate-pulse rounded bg-subtle" />
              <div className="h-8 w-24 animate-pulse rounded-lg bg-subtle" />
            </div>
          </header>
          <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
            <div className="space-y-2">
              <div className="h-7 w-48 animate-pulse rounded bg-subtle" />
              <div className="h-4 w-72 max-w-full animate-pulse rounded bg-subtle" />
            </div>
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </main>
        </div>
      }
    >
      <SettingsLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
