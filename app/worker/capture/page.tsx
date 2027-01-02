import { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceCaptureClient } from "@/components/worker/evidence-capture-client";
import type { WorkerAssignedMilestone } from "@/components/worker/worker-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "Take Photo — Worker",
};

function WorkerCaptureFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-14 border-b border-navy-border bg-navy md:h-16" />
      <div className="mx-auto w-full max-w-md space-y-4 px-4 py-5">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

async function WorkerCaptureLoader({
  searchParams,
}: {
  searchParams: Promise<{ milestoneId?: string }>;
}) {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (!rolesSet.has("worker")) {
    const returnHref =
      rolesSet.has("manager") || ctx.profile?.account_role === "admin"
        ? "/manager"
        : rolesSet.has("client")
        ? "/client"
        : "/welcome";
    return (
      <UnauthorizedState
        title="Worker Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned to a project yet. Ask your Project Manager to invite you."
            : "Only assigned Workers can take and send site photos."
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

  const params = await searchParams;
  const supabase = await getRequestSupabaseClient();
  const { data, error } = await supabase.rpc("get_worker_assigned_milestones");
  if (error) {
    console.error("[worker-capture:LOAD_FAILED]", { hasError: true });
  }

  const milestones = ((data as WorkerAssignedMilestone[] | null) ?? []).map((m) => ({
    ...m,
    site_radius_meters: Number(m.site_radius_meters),
    max_acceptable_gps_accuracy_meters:
      m.max_acceptable_gps_accuracy_meters !== null
        ? Number(m.max_acceptable_gps_accuracy_meters)
        : null,
    gps_borderline_band_meters:
      m.gps_borderline_band_meters !== null
        ? Number(m.gps_borderline_band_meters)
        : null,
  }));

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <EvidenceCaptureClient
      key={params.milestoneId ?? "auto"}
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      milestones={milestones}
      initialMilestoneId={params.milestoneId}
      aiEnabled={isAiEvidenceFeatureActive()}
      loadError={Boolean(error)}
    />
  );
}

export default function WorkerCapturePage(props: {
  searchParams: Promise<{ milestoneId?: string }>;
}) {
  return (
    <Suspense fallback={<WorkerCaptureFallback />}>
      <WorkerCaptureLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
