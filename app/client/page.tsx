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
  title: "Client Progress Portal",
};

function ClientFallback() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <CardSkeleton />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
      <CardSkeleton />
    </div>
  );
}

async function ClientDashboardLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (memberships.length > 0 && !rolesSet.has("client") && !rolesSet.has("manager")) {
    return (
      <UnauthorizedState
        title="Client Portal Access Required"
        description="Your account is assigned exclusively as a Field Worker and cannot access executive Client progress portals."
        returnHref="/worker"
        returnLabel="Return to Worker Workspace"
      />
    );
  }

  const overviewRes = await getClientPortalOverview(ctx.userId);
  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Client Portal Unavailable"
        description={overviewRes.message}
        returnHref={rolesSet.has("manager") ? "/manager" : "/worker"}
        returnLabel="Return to Authorized Workspace"
      />
    );
  }

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Client"];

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
