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
  title: "Approved Photos — Client Portal",
};

function GalleryFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-16 border-b border-slate-200/80 bg-surface" />
      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <CardSkeleton />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

async function ClientEvidenceGalleryLoader({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string | string[] }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const params = await searchParams;
  const rawProjectId =
    typeof params.projectId === "string"
      ? params.projectId.trim() || undefined
      : Array.isArray(params.projectId)
      ? params.projectId[0]?.trim() || undefined
      : undefined;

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
            : "Your account does not have access to this photo gallery."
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

  const overviewRes = await getClientPortalOverview(ctx.userId, rawProjectId);
  if (!overviewRes.ok) {
    const isForbiddenProject = overviewRes.code === "FORBIDDEN_PROJECT";
    const isInvalidProject = overviewRes.code === "INVALID_PROJECT_ID";
    return (
      <UnauthorizedState
        title={
          isForbiddenProject
            ? "Project Access Denied"
            : isInvalidProject
            ? "Project Not Found"
            : "Couldn't Load Approved Photos"
        }
        description={
          isInvalidProject
            ? "We could not find that project. Return to Approved Photos to continue."
            : overviewRes.message
        }
        returnHref={isForbiddenProject || isInvalidProject ? "/client/evidence" : "/client"}
        returnLabel={
          isForbiddenProject || isInvalidProject
            ? "Back to Approved Photos"
            : "Back to My Projects"
        }
      />
    );
  }

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <ClientEvidenceGalleryClient
      key={rawProjectId ?? "my-projects"}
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
      initialProjectId={rawProjectId ?? ""}
    />
  );
}

export default function ClientEvidenceGalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<GalleryFallback />}>
      <ClientEvidenceGalleryLoader searchParams={searchParams} />
    </Suspense>
  );
}
