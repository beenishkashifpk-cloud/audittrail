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
  title: "Evidence Review Queue — Manager",
};

function QueueFallback() {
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
        ? "Return to Worker Workspace"
        : "Return to Client Portal";
    return (
      <UnauthorizedState
        title="Manager Review Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Only authorized project managers can view and decide submitted field evidence."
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
          title="Manager Access Denied"
          description={queueResult.message}
          returnHref="/manager"
          returnLabel="Return to Manager Dashboard"
        />
      );
    }

    return (
      <UnauthorizedState
        title="Unable to Load Review Queue"
        description={queueResult.message}
        returnHref="/manager"
        returnLabel="Return to Manager Dashboard"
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
