import { Suspense } from "react";
import type { Metadata } from "next";
import { EvidenceCaptureClient } from "@/components/worker/evidence-capture-client";
import type { WorkerAssignedMilestone } from "@/components/worker/worker-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Submit Live Evidence",
};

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
        title="Field Worker Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Only assigned Field Workers can capture and submit site evidence."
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
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.rpc("get_worker_assigned_milestones");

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
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      milestones={milestones}
      initialMilestoneId={params.milestoneId}
    />
  );
}

export default function WorkerCapturePage(props: {
  searchParams: Promise<{ milestoneId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md space-y-4 p-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      }
    >
      <WorkerCaptureLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
