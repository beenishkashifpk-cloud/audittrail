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
  const { data: projects } =
    projectIds.length > 0
      ? await supabase.from("projects").select("id, name").in("id", projectIds)
      : { data: [] };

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
        <div className="mx-auto max-w-4xl space-y-4 p-6">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      }
    >
      <SettingsLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
