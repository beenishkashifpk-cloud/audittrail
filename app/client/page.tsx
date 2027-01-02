import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientDashboardClient } from "@/components/client/client-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getClientPortalOverview } from "@/lib/server/client-portal";

export const metadata: Metadata = {
  title: "Project Overview — Client Portal",
};

function ClientFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-16 border-b border-slate-200/80 bg-surface" />
      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <CardSkeleton />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <CardSkeleton />
      </div>
    </div>
  );
}

async function ClientDashboardLoader({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string | string[] }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const params = await searchParams;
  const rawProjectId =
    typeof params.projectId === "string"
      ? params.projectId.trim() || undefined
      : Array.isArray(params.projectId)
      ? params.projectId[0]?.trim() || undefined
      : undefined;

  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (!rolesSet.has("client") && !rolesSet.has("manager")) {
    const returnHref =
      ctx.profile?.account_role === "admin"
        ? "/admin"
        : rolesSet.has("worker")
        ? "/worker"
        : "/welcome";
    return (
      <UnauthorizedState
        title="Client Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been added to a project yet. Ask your Project Manager to invite you."
            : "Your account does not have access to this Client Portal."
        }
        returnHref={returnHref}
        returnLabel={
          memberships.length === 0
            ? "Go to Account Status"
            : "Return to Your Workspace"
        }
      />
    );
  }

  const overviewRes = await getClientPortalOverview(ctx.userId, rawProjectId);
  if (!overviewRes.ok) {
    const isForbiddenProject = overviewRes.code === "FORBIDDEN_PROJECT";
    const isInvalidProject = overviewRes.code === "INVALID_PROJECT_ID";
    return (
      <UnauthorizedState
        title={
          isForbiddenProject
            ? "Project Access Denied"
            : isInvalidProject
            ? "Project Not Found"
            : "Couldn't Load Your Projects"
        }
        description={
          isInvalidProject
            ? "We could not find that project. Return to My Projects to continue."
            : overviewRes.message
        }
        returnHref={
          isForbiddenProject || isInvalidProject
            ? "/client"
            : rolesSet.has("manager")
            ? "/manager"
            : "/worker"
        }
        returnLabel={
          isForbiddenProject || isInvalidProject
            ? "Back to My Projects"
            : "Return to Your Workspace"
        }
      />
    );
  }

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  const aiEnabled = isAiEvidenceFeatureActive();

  return (
    <ClientDashboardClient
      key={rawProjectId ?? "my-projects"}
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      initialOverview={overviewRes.data}
      aiEnabled={aiEnabled}
    />
  );
}

export default function ClientDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<ClientFallback />}>
      <ClientDashboardLoader searchParams={searchParams} />
    </Suspense>
  );
}
