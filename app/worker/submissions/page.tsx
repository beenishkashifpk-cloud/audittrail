import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Camera, History } from "lucide-react";
import { WorkerShell } from "@/components/layout";
import {
  Alert,
  CardSkeleton,
  EmptyState,
  LocalDateTime,
  SubmissionReviewStatusPill,
  UnauthorizedState,
} from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import { formatWorkerHistoryCheckLine } from "@/lib/domain/display-text";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
} from "@/lib/domain/types";
import {
  getRequestSupabaseClient,
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "History — Worker",
};

function WorkerHistoryFallback() {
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
  const [subsRes, assignedRes] = await Promise.all([
    supabase
      .from("submissions")
      .select(
        "id, milestone_id, attempt_number, received_at, captured_at, distance_from_site_meters, gps_accuracy_meters, location_status, duplicate_status, review_status, sha256"
      )
      .eq("worker_id", ctx.userId)
      .order("received_at", { ascending: false })
      .limit(50),
    supabase.rpc("get_worker_assigned_milestones"),
  ]);

  const loadError = Boolean(subsRes.error || assignedRes.error);
  if (loadError) {
    console.error("[worker-submissions:LOAD_FAILED]", {
      submissions: Boolean(subsRes.error),
      milestones: Boolean(assignedRes.error),
    });
  }

  const metaByMilestone = new Map<
    string,
    { title: string; site: string; radius: number; status: MilestoneStatus }
  >();
  for (const m of (assignedRes.data as Array<{
    milestone_id: string;
    title: string;
    site_name: string;
    site_radius_meters: number;
    status: MilestoneStatus;
  }> | null) ?? []) {
    metaByMilestone.set(m.milestone_id, {
      title: m.title,
      site: m.site_name,
      radius: Number(m.site_radius_meters),
      status: m.status,
    });
  }

  const rows = subsRes.data ?? [];
  const counts = {
    total: rows.length,
    waiting: rows.filter((r) => (r.review_status ?? "pending_review") === "pending_review").length,
    approved: rows.filter((r) => r.review_status === "approved").length,
    rejected: rows.filter((r) => r.review_status === "rejected").length,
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
            <div className="worker-card border-t-2 border-t-[#102A43] p-3.5">
              <span className="text-xs font-semibold text-ink-secondary">Total</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
                {counts.total}
              </p>
            </div>
            <div className="worker-card border-t-2 border-t-[#F4B740] p-3.5">
              <span className="text-xs font-semibold text-[var(--status-warning-ink)]">Sent</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
                {counts.waiting}
              </p>
            </div>
            <div className="worker-card border-t-2 border-t-[#0F766E] p-3.5">
              <span className="text-xs font-semibold text-verified">Done</span>
              <p className="telemetry mt-1 font-headline text-2xl font-bold text-verified">
                {counts.approved}
              </p>
            </div>
            <div className="worker-card border-t-2 border-t-[#B42318] p-3.5">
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
            title="No photos sent yet"
            description="Your sent photos and manager decisions will appear here."
            action={
              <Link
                href="/worker/capture"
                className="worker-btn-amber inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Take Photo
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {rows.map((s) => {
              const meta = metaByMilestone.get(s.milestone_id);
              const verStatus = deriveSystemVerificationStatus({
                locationStatus: s.location_status as LocationStatus,
                duplicateStatus: s.duplicate_status as DuplicateStatus,
              });
              const revStatus: SubmissionReviewStatus =
                (s.review_status as SubmissionReviewStatus | null) ??
                "pending_review";
              const canRetake = meta?.status === "rejected" && revStatus === "rejected";
              const checkSummary = formatWorkerHistoryCheckLine({
                locationStatus: s.location_status as LocationStatus,
                distanceMeters:
                  s.distance_from_site_meters !== null
                    ? Number(s.distance_from_site_meters)
                    : null,
                radiusMeters: meta?.radius ?? null,
                duplicateStatus: s.duplicate_status as DuplicateStatus,
              });

              return (
                <article
                  key={s.id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-ink">
                        {meta?.title ?? "Task photo"}
                      </h2>
                      <p className="text-xs text-ink-secondary">
                        {meta?.site ?? "Site"} · Photo #{s.attempt_number}
                      </p>
                    </div>
                    <LocalDateTime
                      iso={s.received_at}
                      variant="dateTime"
                      className="telemetry shrink-0 text-xs text-ink-muted"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SubmissionReviewStatusPill status={revStatus} />
                    <span className="text-xs text-ink-secondary">
                      {checkSummary}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-xs">
                    <details className="text-ink-secondary">
                      <summary className="cursor-pointer font-semibold text-accent">
                        Details
                      </summary>
                      <div className="mt-2 space-y-1 text-xs">
                        <p>
                          Receipt no.:{" "}
                          <span className="telemetry font-semibold text-ink">
                            #{String(s.id).slice(0, 8).toUpperCase()}
                          </span>
                        </p>
                        <p>
                          Location:{" "}
                          <span className="font-medium text-ink">
                            {checkSummary}
                          </span>
                        </p>
                        {verStatus !== "passed" && (
                          <p className="text-ink-muted">
                            Manager will double-check this photo.
                          </p>
                        )}
                      </div>
                    </details>
                    {canRetake && (
                      <Link
                        href={`/worker/capture?milestoneId=${s.milestone_id}`}
                        className="worker-btn-amber inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        Redo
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
    <Suspense fallback={<WorkerHistoryFallback />}>
      <WorkerSubmissionsLoader />
    </Suspense>
  );
}
