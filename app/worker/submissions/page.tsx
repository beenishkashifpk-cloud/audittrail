import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Camera, ChevronDown, History } from "lucide-react";
import { WorkerShell } from "@/components/layout";
import { WorkerContentSkeleton } from "@/components/worker/worker-content-skeleton";
import { WorkerRejectionAssistant } from "@/components/worker/worker-rejection-assistant";
import { isAiEvidenceFeatureActive } from "@/lib/env";
import {
  Alert,
  EmptyState,
  LocalDateTime,
  SubmissionReviewStatusPill,
  UnauthorizedState,
} from "@/components/ui";
import {
  canSubmitForMilestone,
  deriveSystemVerificationStatus,
} from "@/lib/domain/state-machine";
import { formatWorkerHistoryCheckLine } from "@/lib/domain/display-text";
import type { MilestoneStatus } from "@/lib/domain/types";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { loadWorkerOwnSubmissions } from "@/lib/server/worker-history";

export const metadata: Metadata = {
  title: "History — Worker",
};

async function WorkerSubmissionsLoader() {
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
            : "Only assigned Workers can view their submitted photos."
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
  const mappedAssignedPromise = assignedPromise.then((assignedRes) =>
    (
      (assignedRes.data as Array<{
        milestone_id: string;
        project_name: string;
        title: string;
        site_name: string;
        site_radius_meters: number;
        status: MilestoneStatus;
        submission_count: number;
        review_notes: string | null;
        max_resubmissions: number | null;
      }> | null) ?? []
    ).map((m) => ({
      ...m,
      site_radius_meters: Number(m.site_radius_meters),
    }))
  );

  const [assignedRes, subsRes] = await Promise.all([
    assignedPromise,
    loadWorkerOwnSubmissions({
      supabase,
      userId: ctx.userId,
      workerProjectIds,
      limit: 50,
      assignedMilestones: mappedAssignedPromise,
    }),
  ]);

  if (assignedRes.error) {
    console.error("[worker-submissions:MILESTONES_FAILED]", {
      hasError: true,
    });
  }

  const { rows, loadError: subsLoadError } = subsRes;

  const loadError = Boolean(assignedRes.error || subsLoadError);
  const aiEnabled = isAiEvidenceFeatureActive();
  const counts = {
    total: rows.length,
    waiting: rows.filter((r) => r.reviewStatus === "pending_review").length,
    approved: rows.filter((r) => r.reviewStatus === "approved").length,
    rejected: rows.filter((r) => r.reviewStatus === "rejected").length,
  };

  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <WorkerShell
      pageTitle="History"
      backHref="/worker"
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto max-w-2xl space-y-5">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            Some past photo submissions could not load right now. Try refreshing
            the page in a moment.
          </Alert>
        )}

        {rows.length > 0 && (
          <section
            aria-label="Submission totals"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            <div className="worker-card border-t-[3px] border-t-[#102A43] p-3.5">
              <span className="text-xs font-semibold text-ink-secondary">Total</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
                {counts.total}
              </p>
            </div>
            <div className="worker-card border-t-[3px] border-t-[#F4B740] p-3.5">
              <span className="text-xs font-semibold text-[var(--status-warning-ink)]">
                Sent
              </span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
                {counts.waiting}
              </p>
            </div>
            <div className="worker-card border-t-[3px] border-t-[#0F766E] p-3.5">
              <span className="text-xs font-semibold text-verified">Done</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-verified">
                {counts.approved}
              </p>
            </div>
            <div className="worker-card border-t-[3px] border-t-[#B42318] p-3.5">
              <span className="text-xs font-semibold text-danger">Needs retake</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-danger">
                {counts.rejected}
              </p>
            </div>
          </section>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No photos sent yet."
            description="Your sent photos and manager decisions will appear here."
            action={
              <Link
                href="/worker/capture"
                className="worker-btn-amber worker-btn-beam worker-btn-shimmer inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Take Photo</span>
                <ArrowRight
                  className="worker-arrow-right h-4 w-4"
                  aria-hidden="true"
                />
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {rows.map((s) => {
              const verStatus = deriveSystemVerificationStatus({
                locationStatus: s.locationStatus,
                duplicateStatus: s.duplicateStatus,
              });
              const canRetake =
                s.reviewStatus === "rejected" &&
                canSubmitForMilestone({
                  status: s.milestoneStatus,
                  submissionCount: s.submissionCount,
                  maxResubmissions: s.maxResubmissions,
                }).allowed;
              const checkSummary = formatWorkerHistoryCheckLine({
                locationStatus: s.locationStatus,
                distanceMeters: s.distanceMeters,
                radiusMeters: s.siteRadiusMeters,
                duplicateStatus: s.duplicateStatus,
              });
              const receiptCode = `#${String(s.id).slice(0, 8).toUpperCase()}`;

              return (
                <article
                  key={s.id}
                  className={`worker-card flex flex-col gap-3 p-4 ${
                    s.reviewStatus === "rejected"
                      ? "border-l-4 border-l-[#B42318]"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#D9E2EC] bg-[#F5F7FA]">
                      {s.signedImageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={s.signedImageUrl}
                          alt={`Work photo for ${s.milestoneTitle}`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Camera
                          className="h-6 w-6 text-[#52677D]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h2 className="line-clamp-2 text-base font-semibold leading-snug text-ink">
                          {s.milestoneTitle}
                        </h2>
                        <SubmissionReviewStatusPill status={s.reviewStatus} />
                      </div>
                      <p className="text-xs font-medium text-ink-secondary">
                        {s.projectName} · {s.siteName}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-ink-muted">
                        <span>{checkSummary}</span>
                        <LocalDateTime
                          iso={s.receivedAt}
                          variant="dateTime"
                          className="telemetry shrink-0"
                        />
                      </div>
                    </div>
                  </div>

                  {s.reviewStatus === "rejected" && s.retakeNote && (
                    <div className="rounded-lg bg-[var(--status-danger-bg)] px-3 py-2.5 text-sm leading-relaxed text-[var(--status-danger-ink)]">
                      <span className="font-semibold">Manager says: </span>
                      {s.retakeNote}
                    </div>
                  )}

                  {aiEnabled && s.reviewStatus === "rejected" && (
                    <WorkerRejectionAssistant
                      submissionId={s.id}
                      milestoneId={s.milestoneId}
                      canRetake={canRetake}
                    />
                  )}

                  {s.reviewStatus === "rejected" &&
                    !canRetake &&
                    s.milestoneStatus === "approved" && (
                      <p className="rounded-lg bg-[var(--status-verified-bg)] px-3 py-2 text-xs font-medium text-[var(--status-verified-ink)]">
                        A newer photo for this task has since been approved.
                      </p>
                    )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-xs">
                    <details className="min-w-0 flex-1 text-ink-secondary">
                      <summary className="worker-summary-btn cursor-pointer list-none gap-1.5 px-2 -mx-2 text-sm text-accent hover:bg-[#E6F4F2]/70">
                        <span>Details</span>
                        <ChevronDown
                          className="worker-chevron h-4 w-4"
                          aria-hidden="true"
                        />
                      </summary>
                      <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200/80 bg-[#F5F7FA] p-3 text-xs">
                        <p>
                          Receipt number:{" "}
                          <span className="telemetry font-semibold text-ink">
                            {receiptCode}
                          </span>
                        </p>
                        <p>
                          Location result:{" "}
                          <span className="font-medium text-ink">
                            {checkSummary}
                          </span>
                        </p>
                        <p>
                          Location accuracy:{" "}
                          <span className="telemetry font-medium text-ink">
                            {s.gpsAccuracyMeters !== null
                              ? `±${Math.round(s.gpsAccuracyMeters)} m`
                              : "Not captured"}
                          </span>
                        </p>
                        <p>
                          Sent at:{" "}
                          <LocalDateTime
                            iso={s.receivedAt}
                            variant="dateTime"
                            className="telemetry font-medium text-ink"
                          />
                        </p>
                        <p className="text-ink-muted">
                          Photo upload #{s.attemptNumber}
                        </p>
                        {s.reviewStatus !== "approved" && verStatus !== "passed" && (
                          <p className="font-medium text-[var(--status-warning-ink)]">
                            Manager will double-check this location or photo note.
                          </p>
                        )}
                      </div>
                    </details>

                    {canRetake && (
                      <Link
                        href={`/worker/capture?milestoneId=${s.milestoneId}`}
                        className="worker-btn-amber worker-btn-beam worker-btn-shimmer inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>Retake Photo</span>
                        <ArrowRight
                          className="worker-arrow-right h-4 w-4"
                          aria-hidden="true"
                        />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </WorkerShell>
  );
}

export default function WorkerSubmissionsPage() {
  return (
    <Suspense fallback={<WorkerContentSkeleton variant="submissions" />}>
      <WorkerSubmissionsLoader />
    </Suspense>
  );
}
