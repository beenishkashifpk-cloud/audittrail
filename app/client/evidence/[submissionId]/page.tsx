import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientEvidenceDetailClient } from "@/components/client/client-evidence-detail-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getClientApprovedEvidenceDetail } from "@/lib/server/client-portal";

export const metadata: Metadata = {
  title: "Approved Photo — Client Portal",
};

function DetailFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-16 border-b border-slate-200/80 bg-surface" />
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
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

async function ClientEvidenceDetailLoader({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const { submissionId } = await params;

  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (!rolesSet.has("client") && !rolesSet.has("manager")) {
    const returnHref = rolesSet.has("worker")
      ? "/worker"
      : ctx.profile?.account_role === "admin"
      ? "/manager"
      : "/welcome";
    return (
      <UnauthorizedState
        title="Client Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been added to a project yet. Ask your Project Manager to invite you."
            : "Your account does not have access to this Client Portal page."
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

  const res = await getClientApprovedEvidenceDetail(ctx.userId, submissionId);
  if (!res.ok) {
    return (
      <UnauthorizedState
        title={
          res.status === 403
            ? "This Photo Is Not Available"
            : "Photo Not Found"
        }
        description={res.message}
        returnHref="/client/evidence"
        returnLabel="Back to Approved Photos"
      />
    );
  }

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <ClientEvidenceDetailClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      initialDetail={res.data}
    />
  );
}

export default function ClientEvidenceDetailPage({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  return (
    <Suspense fallback={<DetailFallback />}>
      <ClientEvidenceDetailLoader params={params} />
    </Suspense>
  );
}
