import { Suspense } from "react";
import type { Metadata } from "next";
import { PenaltiesClient } from "@/components/manager/penalties-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getManagerPenaltiesOverview } from "@/lib/server/penalties";
import { getManagerReviewQueue } from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Weather Exemptions & Penalties — Manager",
};

function PenaltiesFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );
}

async function ManagerPenaltiesLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (memberships.length > 0 && !rolesSet.has("manager")) {
    return (
      <UnauthorizedState
        title="Manager Access Required"
        description="Only authorized project managers can manage Open-Meteo weather exemptions, financial penalty rules, and email delivery retries."
        returnHref={rolesSet.has("worker") ? "/worker" : "/client"}
        returnLabel="Return to Your Workspace"
      />
    );
  }

  const [overviewRes, queueRes] = await Promise.all([
    getManagerPenaltiesOverview(ctx.userId),
    getManagerReviewQueue(ctx.userId),
  ]);

  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Unable to Load Weather & Penalties"
        description={overviewRes.message}
        returnHref="/manager"
        returnLabel="Return to Manager Dashboard"
      />
    );
  }

  const pendingReviewCount = queueRes.ok ? queueRes.data.counts.pendingReview : 0;
  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Manager"];

  return (
    <PenaltiesClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      initialOverview={overviewRes.data}
    />
  );
}

export default function ManagerPenaltiesPage() {
  return (
    <Suspense fallback={<PenaltiesFallback />}>
      <ManagerPenaltiesLoader />
    </Suspense>
  );
}
