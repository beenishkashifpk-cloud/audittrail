import { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceInspectorClient } from "@/components/manager/evidence-inspector-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import {
  getManagerReviewQueue,
  getManagerSubmissionDetail,
} from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Evidence Detail Inspector — Manager",
};

function InspectorFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      <CardSkeleton />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CardSkeleton />
        </div>
        <div className="lg:col-span-5">
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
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
        ? "Return to Worker Workspace"
        : "Return to Client Portal";
    return (
      <UnauthorizedState
        title="Manager Review Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Only authorized project managers can inspect evidence telemetry and record approval or rejection decisions."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const [detailRes, queueRes] = await Promise.all([
    getManagerSubmissionDetail(ctx.userId, submissionId),
    getManagerReviewQueue(ctx.userId, {}, { allowAdminEmpty: isAdmin }),
  ]);

  if (!detailRes.ok) {
    if (detailRes.status === 403) {
      return (
        <UnauthorizedState
          title="Unauthorized Evidence Access"
          description="You do not hold a manager role on the project associated with this submission."
          returnHref="/manager/reviews"
          returnLabel="Return to Review Queue"
        />
      );
    }

    return (
      <UnauthorizedState
        title={
          detailRes.status === 404
            ? "Submission Not Found"
            : "Unable to Load Evidence"
        }
        description={detailRes.message}
        returnHref="/manager/reviews"
        returnLabel="Return to Review Queue"
      />
    );
  }

  const pendingCount = queueRes.ok ? queueRes.data.counts.pendingReview : 0;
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
