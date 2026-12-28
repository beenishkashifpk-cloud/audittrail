import { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceInspectorClient } from "@/components/manager/evidence-inspector-client";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import {
  getManagerPendingReviewCount,
  getManagerSubmissionDetail,
} from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Review Submission — Manager",
};

function InspectorFallback() {
  return <ManagerContentSkeleton variant="inspector" />;
}

async function EvidenceInspectorLoader({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const { submissionId } = await params;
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
            : "Only Project Managers can inspect site photos and record approval decisions."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const [detailRes, pendingCount] = await Promise.all([
    getManagerSubmissionDetail(ctx.userId, submissionId),
    getManagerPendingReviewCount(ctx.userId),
  ]);

  if (!detailRes.ok) {
    if (detailRes.status === 403) {
      return (
        <UnauthorizedState
          title="You don't have access to this submission"
          description="You are not assigned as a Manager for this project."
          returnHref="/manager/reviews"
          returnLabel="Back to Evidence Review"
        />
      );
    }

    return (
      <UnauthorizedState
        title={
          detailRes.status === 404
            ? "Submission Not Found"
            : "Couldn't Load Submission"
        }
        description={detailRes.message}
        returnHref="/manager/reviews"
        returnLabel="Back to Evidence Review"
      />
    );
  }

  const authorizedRoles =
    rolesSet.size > 0
      ? Array.from(rolesSet).map((r) => r[0].toUpperCase() + r.slice(1))
      : ["Admin"];

  return (
    <EvidenceInspectorClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingCount}
      initialDetail={detailRes.data}
    />
  );
}

export default function ManagerSubmissionInspectorPage({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  return (
    <Suspense fallback={<InspectorFallback />}>
      <EvidenceInspectorLoader params={params} />
    </Suspense>
  );
}
