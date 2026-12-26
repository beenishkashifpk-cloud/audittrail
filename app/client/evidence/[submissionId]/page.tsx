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
  title: "Approved Evidence Detail — Client Portal",
};

function DetailFallback() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <CardSkeleton />
      <CardSkeleton />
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
        title="Client Portal Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Your account cannot view Client Portal evidence pages."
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
            ? "Access Restricted to Approved Authorized Evidence"
            : "Approved Evidence Not Found"
        }
        description={res.message}
        returnHref="/client/evidence"
        returnLabel="Return to Approved Gallery"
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
