import { Suspense } from "react";
import type { Metadata } from "next";
import { z } from "zod";
import { PenaltiesClient } from "@/components/manager/penalties-client";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { getManagerPenaltiesOverview } from "@/lib/server/penalties";
import { getManagerPendingReviewCount } from "@/lib/server/reviews";

export const metadata: Metadata = {
  title: "Delays & Weather — Manager",
};

const uuidSchema = z.string().uuid();

function PenaltiesFallback() {
  return <ManagerContentSkeleton variant="penalties" />;
}

async function ManagerPenaltiesLoader({
  searchParamsPromise,
}: {
  searchParamsPromise?: Promise<{ projectId?: string | string[] }>;
}) {
  const sp = searchParamsPromise ? await searchParamsPromise : {};
  const rawProjectId = Array.isArray(sp.projectId)
    ? sp.projectId[0]
    : sp.projectId;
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
        : "Return to Your Workspace";
    return (
      <UnauthorizedState
        title="Manager Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned to a project yet. Ask a Project Manager or administrator to invite you."
            : "Only Project Managers can check delays, weather information, and team updates."
        }
        returnHref={returnHref}
        returnLabel={returnLabel}
      />
    );
  }

  const validRequestedId =
    rawProjectId && uuidSchema.safeParse(rawProjectId).success
      ? rawProjectId
      : undefined;

  const isMemberOfRequested = validRequestedId
    ? memberships.some(
        (m) => m.role === "manager" && m.project_id === validRequestedId
      )
    : false;

  const [overviewRes, pendingReviewCount] = await Promise.all([
    getManagerPenaltiesOverview(
      ctx.userId,
      isMemberOfRequested ? validRequestedId : undefined,
      { allowAdminEmpty: isAdmin, defaultToFirstProject: true }
    ),
    getManagerPendingReviewCount(ctx.userId),
  ]);

  if (!overviewRes.ok) {
    return (
      <UnauthorizedState
        title="Couldn't Load Delays & Weather"
        description={overviewRes.message}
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
    <PenaltiesClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      initialOverview={overviewRes.data}
    />
  );
}

export default function ManagerPenaltiesPage({
  searchParams,
}: {
  searchParams?: Promise<{ projectId?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<PenaltiesFallback />}>
      <ManagerPenaltiesLoader searchParamsPromise={searchParams} />
    </Suspense>
  );
}
