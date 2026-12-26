import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientEvidenceGalleryClient } from "@/components/client/client-evidence-gallery-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getClientPortalOverview } from "@/lib/server/client-portal";

export const metadata: Metadata = {
  title: "Approved Evidence Gallery — Client Portal",
};

function GalleryFallback() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <CardSkeleton />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

async function ClientEvidenceGalleryLoader() {
  const ctx = await requireAuthenticatedPage();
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
            : "Only authorized Clients (or reviewing Project Managers) can access this approved evidence gallery."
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

  const overviewRes = await getClientPortalOverview(ctx.userId);
  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Gallery Unavailable"
        description={overviewRes.message}
        returnHref="/client"
        returnLabel="Return to Client Portal"
      />
    );
  }

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <ClientEvidenceGalleryClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      projects={overviewRes.data.projects.map((p) => ({
        id: p.id,
        name: p.name,
        code: p.code,
        sites: p.sites.map((s) => ({ id: s.id, name: s.name })),
      }))}
      initialEvidence={overviewRes.data.approvedEvidence}
    />
  );
}

export default function ClientEvidenceGalleryPage() {
  return (
    <Suspense fallback={<GalleryFallback />}>
      <ClientEvidenceGalleryLoader />
    </Suspense>
  );
}
