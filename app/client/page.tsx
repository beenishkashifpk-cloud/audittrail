import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientDashboardClient } from "@/components/client/client-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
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
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <CardSkeleton />
      </div>
    </div>
  );
}

async function ClientDashboardLoader() {
  const ctx = await requireAuthenticatedPage();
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

  const overviewRes = await getClientPortalOverview(ctx.userId);
  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Couldn't Load Your Projects"
        description={overviewRes.message}
        returnHref={rolesSet.has("manager") ? "/manager" : "/worker"}
        returnLabel="Return to Your Workspace"
      />
    );
  }

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <ClientDashboardClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      initialOverview={overviewRes.data}
    />
  );
}

export default function ClientDashboardPage() {
  return (
    <Suspense fallback={<ClientFallback />}>
      <ClientDashboardLoader />
    </Suspense>
  );
}
