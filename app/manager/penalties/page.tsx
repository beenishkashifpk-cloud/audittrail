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
  title: "Delays & Weather — Manager",
};

function PenaltiesFallback() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200/80 bg-surface" />
        <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

async function ManagerPenaltiesLoader() {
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
            : "Only Project Managers can check delays, weather exemptions, and email updates."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const [overviewRes, queueRes] = await Promise.all([
    getManagerPenaltiesOverview(ctx.userId, undefined, { allowAdminEmpty: isAdmin }),
    getManagerReviewQueue(ctx.userId, {}, { allowAdminEmpty: isAdmin }),
  ]);

  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Couldn't Load Delays & Weather"
        description={overviewRes.message}
        returnHref="/manager"
        returnLabel="Back to Dashboard"
      />
    );
  }

  const pendingReviewCount = queueRes.ok ? queueRes.data.counts.pendingReview : 0;
  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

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
