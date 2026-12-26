import { Suspense } from "react";
import type { Metadata } from "next";
import { ReviewQueueClient } from "@/components/manager/review-queue-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getManagerReviewQueue } from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Evidence Review — Manager",
};

function QueueFallback() {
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

async function ManagerReviewsLoader() {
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
        : rolesSet.has("worker")
        ? "Go to Worker Workspace"
        : "Go to Client Portal";
    return (
      <UnauthorizedState
        title="Manager Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned to a project yet. Ask a Project Manager or administrator to invite you."
            : "Only Project Managers can review submitted site photos and record decisions."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const queueResult = await getManagerReviewQueue(ctx.userId, {}, { allowAdminEmpty: isAdmin });
  if (!queueResult.ok) {
    if (queueResult.status === 403) {
      return (
        <UnauthorizedState
          title="You don't have access to this page"
          description={queueResult.message}
          returnHref="/manager"
          returnLabel="Back to Dashboard"
        />
      );
    }

    return (
      <UnauthorizedState
        title="Couldn't Load Review Queue"
        description={queueResult.message}
        returnHref="/manager"
        returnLabel="Back to Dashboard"
      />
    );
  }

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

  return (
    <ReviewQueueClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      initialQueue={queueResult.data}
    />
  );
}

export default function ManagerReviewsPage() {
  return (
    <Suspense fallback={<QueueFallback />}>
      <ManagerReviewsLoader />
    </Suspense>
  );
}
