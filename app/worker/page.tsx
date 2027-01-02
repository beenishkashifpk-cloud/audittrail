import { Suspense } from "react";
import type { Metadata } from "next";
import {
  WorkerDashboardClient,
  type WorkerAssignedMilestone,
  type WorkerSubmissionHistoryItem,
} from "@/components/worker/worker-dashboard-client";
import { WorkerContentSkeleton } from "@/components/worker/worker-content-skeleton";
import { UnauthorizedState } from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import type { SubmissionReviewStatus } from "@/lib/domain/types";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { loadWorkerOwnSubmissions } from "@/lib/server/worker-history";

export const metadata: Metadata = {
  title: "My Tasks — Worker",
};

async function WorkerDashboardLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (!rolesSet.has("worker")) {
    const returnHref =
      ctx.profile?.account_role === "admin"
        ? "/admin"
        : rolesSet.has("manager")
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

  const supabase = await getRequestSupabaseClient();
  const workerProjectIds = memberships
    .filter((m) => m.role === "worker")
    .map((m) => m.project_id);

  const assignedPromise = (async () =>
    supabase.rpc("get_worker_assigned_milestones"))();
  const milestonesPromise = assignedPromise.then((assignedRes) =>
    ((assignedRes.data as WorkerAssignedMilestone[] | null) ?? []).map((m) => ({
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
    }))
  );

  const [assignedRes, milestones, subsRes] = await Promise.all([
    assignedPromise,
    milestonesPromise,
    loadWorkerOwnSubmissions({
      supabase,
      userId: ctx.userId,
      workerProjectIds,
      limit: 20,
      signedLimit: 3,
      assignedMilestones: milestonesPromise,
    }),
  ]);

  if (assignedRes.error) {
    console.error("[worker-dashboard:MILESTONES_LOAD_FAILED]", {
      hasError: true,
    });
  }

  const { rows: submissionRows, loadError: subsLoadError } = subsRes;

  const loadError = Boolean(assignedRes.error || subsLoadError);

  const history: WorkerSubmissionHistoryItem[] = submissionRows.map((s) => ({
    id: s.id,
    milestoneId: s.milestoneId,
    milestoneTitle: s.milestoneTitle,
    projectName: s.projectName,
    siteName: s.siteName,
    attemptNumber: s.attemptNumber,
    receivedAt: s.receivedAt,
    distanceMeters: s.distanceMeters,
    siteRadiusMeters: s.siteRadiusMeters,
    locationStatus: s.locationStatus,
    signedImageUrl: s.signedImageUrl,
    systemVerificationStatus: deriveSystemVerificationStatus({
      locationStatus: s.locationStatus,
      duplicateStatus: s.duplicateStatus,
    }),
    reviewStatus: s.reviewStatus satisfies SubmissionReviewStatus,
  }));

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
      aiEnabled={isAiEvidenceFeatureActive()}
      loadError={loadError}
    />
  );
}

export default function WorkerDashboardPage() {
  return (
    <Suspense fallback={<WorkerContentSkeleton variant="dashboard" />}>
      <WorkerDashboardLoader />
    </Suspense>
  );
}
