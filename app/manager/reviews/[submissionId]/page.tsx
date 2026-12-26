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
  title: "Review Submission — Manager",
};

function InspectorFallback() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-16 border-b border-slate-200/80 bg-surface" />
        <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6">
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

  const [detailRes, queueRes] = await Promise.all([
    getManagerSubmissionDetail(ctx.userId, submissionId),
    getManagerReviewQueue(ctx.userId, {}, { allowAdminEmpty: isAdmin }),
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
