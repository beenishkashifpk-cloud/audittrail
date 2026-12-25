"use client";

import Link from "next/link";
import {
  Camera,
  ChevronRight,
  ClipboardList,
  Clock,
  MapPin,
} from "lucide-react";
import { WorkerShell } from "@/components/layout";
import {
  EmptyState,
  MilestoneStatusPill,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import type {
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";

export interface WorkerAssignedMilestone {
  milestone_id: string;
  project_id: string;
  project_name: string;
  site_id: string;
  site_name: string;
  site_latitude: number;
  site_longitude: number;
  site_radius_meters: number;
  site_timezone: string;
  title: string;
  description: string | null;
  due_at: string;
  status: MilestoneStatus;
  submission_count: number;
  review_notes: string | null;
  max_acceptable_gps_accuracy_meters: number | null;
  gps_borderline_band_meters: number | null;
  max_resubmissions: number | null;
}

export interface WorkerSubmissionHistoryItem {
  id: string;
  milestoneId: string;
  milestoneTitle: string;
  siteName: string;
  attemptNumber: number;
  receivedAt: string;
  distanceMeters: number | null;
  siteRadiusMeters: number | null;
  systemVerificationStatus: SystemVerificationStatus;
  reviewStatus: SubmissionReviewStatus;
}

export interface WorkerDashboardClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  milestones: WorkerAssignedMilestone[];
  history: WorkerSubmissionHistoryItem[];
}

export function WorkerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  milestones,
  history,
}: WorkerDashboardClientProps) {
  const rejectedMilestones = milestones.filter((m) => m.status === "rejected");
  const activePendingMilestones = milestones.filter(
    (m) => m.status === "pending" || m.status === "submitted"
  );
  const pendingReviewCount = milestones.filter((m) => m.status === "submitted").length;

  return (
    <WorkerShell
      pageTitle="My Milestones"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        {/* Stitch v2 3-Column Worker KPI Strip */}
        <section aria-label="Assigned milestone counts" className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]">
            <span className="text-[11px] font-semibold text-ink-secondary">Assigned</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
              {milestones.length}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]">
            <span className="text-[11px] font-semibold text-warning">Pending Review</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
              {pendingReviewCount}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]">
            <span className="text-[11px] font-semibold text-danger">Rejected</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-danger">
              {rejectedMilestones.length}
            </p>
          </div>
        </section>

        {/* Action Required: Rejected Submissions with Manager Reason */}
        {rejectedMilestones.length > 0 && (
          <section className="space-y-3" aria-label="Action required rejections">
            <h2 className="font-headline text-base font-semibold text-ink">
              Action Required (Resubmission)
            </h2>
            {rejectedMilestones.map((m) => {
              const latestSub = history.find((h) => h.milestoneId === m.milestone_id);
              return (
                <article
                  key={m.milestone_id}
                  className="flex flex-col gap-3 rounded-xl border border-danger bg-surface p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {latestSub && (
                      <SystemVerificationPill status={latestSub.systemVerificationStatus} />
                    )}
                    <MilestoneStatusPill status="rejected" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{m.title}</h3>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {m.project_name} · {m.site_name}
                    </p>
                  </div>
                  {m.review_notes && (
                    <div className="rounded-lg bg-[var(--status-danger-bg)] p-3 text-xs text-[var(--status-danger-ink)]">
                      <span className="font-semibold">Manager Rejection Reason: </span>
                      {m.review_notes}
                    </div>
                  )}
                  <Link
                    href={`/worker/capture?milestoneId=${m.milestone_id}`}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Resubmit Live Evidence
                  </Link>
                </article>
              );
            })}
          </section>
        )}

        {/* Assigned Milestones & Deadlines */}
        <section className="space-y-3" aria-label="Upcoming assigned milestones">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h2 className="font-headline text-base font-semibold text-ink">
              Assigned Milestones
            </h2>
            <span className="text-xs text-ink-secondary">
              Tap a milestone to capture live site photo
            </span>
          </div>

          {activePendingMilestones.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No active milestones awaiting capture"
              description={
                milestones.length === 0
                  ? "No milestones are currently assigned to your account. Ask your Project Manager to assign you."
                  : "All assigned milestones have been submitted or approved."
              }
            />
          ) : (
            <div className="space-y-3">
              {activePendingMilestones.map((m) => {
                const isPendingCapture = m.status === "pending";
                return (
                  <Link
                    key={m.milestone_id}
                    href={`/worker/capture?milestoneId=${m.milestone_id}`}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-accent"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-accent">
                        {m.project_name}
                      </span>
                      <span className="telemetry inline-flex items-center gap-1 text-xs font-medium text-warning">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Due{" "}
                        <span suppressHydrationWarning>
                          {new Date(m.due_at).toLocaleDateString("en-US", {
                            month: "short",
                            day: "2-digit",
                          })}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold text-ink">
                          {m.title}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-secondary">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-verified" aria-hidden="true" />
                          <span className="truncate">
                            {m.site_name} · {m.site_radius_meters}m configured radius
                          </span>
                        </p>
                      </div>
                      <ChevronRight
                        className="h-5 w-5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="flex items-center justify-between border-t border-border pt-2.5">
                      <MilestoneStatusPill status={m.status} />
                      <span className="text-xs font-semibold text-accent">
                        {isPendingCapture ? "Capture Evidence →" : "View Status →"}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Submission History with Separate Verification & Review Badges */}
        <section className="space-y-3" aria-label="Recent submission history">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-base font-semibold text-ink">
              Recent Submissions
            </h2>
            <Link
              href="/worker/submissions"
              className="text-xs font-semibold text-accent hover:underline"
            >
              View all
            </Link>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface/60 p-6 text-center text-sm text-ink-secondary">
              No evidence submitted yet. Completed captures and server
              verification receipts will appear here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {item.milestoneTitle}
                      </p>
                      <p className="truncate text-xs text-ink-secondary">
                        {item.siteName} · Attempt #{item.attemptNumber}
                        {item.distanceMeters !== null && item.siteRadiusMeters !== null
                          ? ` · ${Math.round(item.distanceMeters)}m / ${item.siteRadiusMeters}m`
                          : ""}
                      </p>
                    </div>
                    <span
                      suppressHydrationWarning
                      className="telemetry shrink-0 text-xs text-ink-muted"
                    >
                      {new Date(item.receivedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "2-digit",
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SystemVerificationPill status={item.systemVerificationStatus} />
                    <SubmissionReviewStatusPill status={item.reviewStatus} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </WorkerShell>
  );
}
