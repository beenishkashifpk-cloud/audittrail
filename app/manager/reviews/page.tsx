import { Suspense } from "react";
import type { Metadata } from "next";
import { z } from "zod";
import { ReviewQueueClient } from "@/components/manager/review-queue-client";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import type {
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getManagerReviewQueue } from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Evidence Review — Manager",
};

const uuidSchema = z.string().uuid();
const REVIEW_STATUS_VALUES = new Set<string>([
  "all",
  "pending_review",
  "approved",
  "rejected",
  "superseded",
]);
const CHECK_FILTER_VALUES = new Set<string>([
  "all",
  "attention",
  "passed",
  "needs_review",
  "failed",
  "pending",
]);

function QueueFallback() {
  return <ManagerContentSkeleton variant="reviews" />;
}

async function ManagerReviewsLoader({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; checks?: string; projectId?: string }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const [memberships, params] = await Promise.all([
    getUserProjectMemberships(ctx.userId),
    searchParams,
  ]);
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

  // Always fetch unfiltered so KPI cards and status tab counts stay 100% consistent with the Dashboard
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

  const initialReviewStatus =
    params.status && REVIEW_STATUS_VALUES.has(params.status)
      ? (params.status as "all" | SubmissionReviewStatus)
      : undefined;
  const initialVerificationFilter =
    params.checks && CHECK_FILTER_VALUES.has(params.checks)
      ? (params.checks as "all" | "attention" | SystemVerificationStatus)
      : undefined;
  const initialProjectId =
    params.projectId && uuidSchema.safeParse(params.projectId).success
      ? params.projectId
      : undefined;

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

  return (
    <ReviewQueueClient
      key={`${initialReviewStatus ?? "auto"}:${initialVerificationFilter ?? "all"}:${initialProjectId ?? "all"}`}
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      initialQueue={queueResult.data}
      initialReviewStatus={initialReviewStatus}
      initialVerificationFilter={initialVerificationFilter}
      initialProjectId={initialProjectId}
    />
  );
}

export default function ManagerReviewsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; checks?: string; projectId?: string }>;
}) {
  return (
    <Suspense fallback={<QueueFallback />}>
      <ManagerReviewsLoader searchParams={searchParams} />
    </Suspense>
  );
}
