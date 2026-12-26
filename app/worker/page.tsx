import { Suspense } from "react";
import type { Metadata } from "next";
import {
  WorkerDashboardClient,
  type WorkerAssignedMilestone,
  type WorkerSubmissionHistoryItem,
} from "@/components/worker/worker-dashboard-client";
import { CardSkeleton, UnauthorizedState } from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  SubmissionReviewStatus,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "My Tasks — Worker",
};

function WorkerDashboardFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-14 border-b border-navy-border bg-navy md:h-16" />
      <div className="mx-auto w-full max-w-2xl space-y-4 px-4 py-5 sm:px-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

async function WorkerDashboardLoader() {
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
            : "Your account does not have a Worker role on any project."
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

  const supabase = await createServerSupabaseClient();
  const [assignedRes, subsRes] = await Promise.all([
    supabase.rpc("get_worker_assigned_milestones"),
    supabase
      .from("submissions")
      .select(
        "id, milestone_id, attempt_number, received_at, distance_from_site_meters, location_status, duplicate_status, review_status"
      )
      .eq("worker_id", ctx.userId)
      .order("received_at", { ascending: false })
      .limit(20),
  ]);

  const loadError = Boolean(assignedRes.error || subsRes.error);
  if (loadError) {
    console.error("[worker-dashboard:LOAD_FAILED]", {
      milestones: Boolean(assignedRes.error),
      submissions: Boolean(subsRes.error),
    });
  }

  const milestones = ((assignedRes.data as WorkerAssignedMilestone[] | null) ?? []).map(
    (m) => ({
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
    })
  );

  const milestoneById = new Map(milestones.map((m) => [m.milestone_id, m]));

  const history: WorkerSubmissionHistoryItem[] = (subsRes.data ?? []).map((s) => {
    const m = milestoneById.get(s.milestone_id);

    return {
      id: s.id as string,
      milestoneId: s.milestone_id as string,
      milestoneTitle: m?.title ?? "Assigned Task",
      siteName: m?.site_name ?? "Site",
      attemptNumber: Number(s.attempt_number),
      receivedAt: s.received_at as string,
      distanceMeters:
        s.distance_from_site_meters !== null
          ? Number(s.distance_from_site_meters)
          : null,
      siteRadiusMeters: m?.site_radius_meters ?? null,
      systemVerificationStatus: deriveSystemVerificationStatus({
        locationStatus: s.location_status as LocationStatus,
        duplicateStatus: s.duplicate_status as DuplicateStatus,
      }),
      reviewStatus:
        (s.review_status as SubmissionReviewStatus | null) ?? "pending_review",
    };
  });

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <WorkerDashboardClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
      milestones={milestones}
      history={history}
      loadError={loadError}
    />
  );
}

export default function WorkerDashboardPage() {
  return (
    <Suspense fallback={<WorkerDashboardFallback />}>
      <WorkerDashboardLoader />
    </Suspense>
  );
}
