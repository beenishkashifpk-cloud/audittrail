"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { WorkerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  MilestoneStatusPill,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import { formatDistanceCompact } from "@/lib/domain/worker-labels";
import type {
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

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
  loadError?: boolean;
}

export function WorkerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  milestones,
  history,
  loadError = false,
}: WorkerDashboardClientProps) {
  const router = useRouter();
  const nowMs = React.useSyncExternalStore(
    subscribeNow,
    getClientMinuteMs,
    getServerMinuteMs
  );

  const rejectedMilestones = milestones.filter((m) => m.status === "rejected");
  const todoMilestones = milestones.filter((m) => m.status === "pending");
  const waitingMilestones = milestones.filter((m) => m.status === "submitted");
  const approvedMilestones = milestones.filter((m) => m.status === "approved");
  const activeMilestones = [...todoMilestones, ...waitingMilestones];

  const isPastDue = (dueAt: string, status: MilestoneStatus) =>
    nowMs !== null &&
    (status === "pending" || status === "rejected") &&
    new Date(dueAt).getTime() < nowMs;

  return (
    <WorkerShell
      pageTitle="My Tasks"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Your tasks could not load completely right now. Try refreshing
                in a moment.
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </Alert>
        )}

        {/* Friendly intro line */}
        <p className="text-sm text-ink-secondary">
          See which site photos need to be taken, sent again, or are waiting for
          review.
        </p>

        {/* 2×2 on mobile, 4×1 on tablet/desktop summary strip */}
        <section
          aria-label="Your task summary"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <div className="rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
            <span className="text-xs font-semibold text-ink-secondary">To Do</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
              {todoMilestones.length}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Needs a photo</p>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
            <span className="text-xs font-semibold text-danger">Retake</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-danger">
              {rejectedMilestones.length}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Action needed</p>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
            <span className="text-xs font-semibold text-warning">Waiting</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-ink">
              {waitingMilestones.length}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">In review</p>
          </div>
          <div className="rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
            <span className="text-xs font-semibold text-verified">Approved</span>
            <p className="telemetry mt-1 font-headline text-2xl font-bold text-verified">
              {approvedMilestones.length}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">Completed</p>
          </div>
        </section>

        {/* Action Needed: Rejected Tasks */}
        {rejectedMilestones.length > 0 && (
          <section className="space-y-3" aria-label="Tasks needing a new photo">
            <h2 className="font-headline text-base font-semibold text-ink">
              Needs a New Photo
            </h2>
            {rejectedMilestones.map((m) => {
              const latestSub = history.find((h) => h.milestoneId === m.milestone_id);
              const overdue = isPastDue(m.due_at, m.status);
              return (
                <article
                  key={m.milestone_id}
                  className="flex flex-col gap-3 rounded-xl border border-danger/70 bg-surface p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MilestoneStatusPill status="rejected" />
                      {overdue && <Badge tone="danger">Past Due</Badge>}
                    </div>
                    {latestSub && (
                      <SystemVerificationPill status={latestSub.systemVerificationStatus} />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{m.title}</h3>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {m.project_name} · {m.site_name}
                    </p>
                  </div>
                  {m.review_notes && (
                    <div className="rounded-lg bg-[var(--status-danger-bg)] p-3 text-xs leading-relaxed text-[var(--status-danger-ink)]">
                      <span className="font-semibold">Why a retake is needed: </span>
                      {m.review_notes}
                    </div>
                  )}
                  <Link
                    href={`/worker/capture?milestoneId=${m.milestone_id}`}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Take a New Photo
                  </Link>
                </article>
              );
            })}
          </section>
        )}

        {/* Active Tasks (To Do & Waiting for Review) */}
        <section className="space-y-3" aria-label="Your current tasks">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h2 className="font-headline text-base font-semibold text-ink">
              Your Tasks
            </h2>
            <span className="text-xs text-ink-secondary">
              Tap a task to take a site photo
            </span>
          </div>

          {activeMilestones.length === 0 ? (
            <EmptyState
              icon={
                milestones.length > 0 && approvedMilestones.length === milestones.length ? (
                  <CheckCircle2 className="h-5 w-5 text-verified" />
                ) : (
                  <ClipboardList className="h-5 w-5" />
                )
              }
              title={
                milestones.length === 0
                  ? "No tasks assigned yet"
                  : rejectedMilestones.length > 0
                  ? "No other tasks waiting"
                  : "All caught up!"
              }
              description={
                milestones.length === 0
                  ? "Ask your Project Manager to assign you to a project task."
                  : rejectedMilestones.length > 0
                  ? "Complete the retake shown above when you're ready."
                  : "Every assigned task has already been approved."
              }
            />
          ) : (
            <div className="space-y-3">
              {activeMilestones.map((m) => {
                const isPendingCapture = m.status === "pending";
                const overdue = isPastDue(m.due_at, m.status);
                return (
                  <Link
                    key={m.milestone_id}
                    href={
                      isPendingCapture
                        ? `/worker/capture?milestoneId=${m.milestone_id}`
                        : "/worker/submissions"
                    }
                    className="flex flex-col gap-2.5 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-accent"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-accent">
                        {m.project_name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {overdue && <Badge tone="danger">Past Due</Badge>}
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
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold text-ink">
                          {m.title}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-secondary">
                          <MapPin
                            className="h-3.5 w-3.5 shrink-0 text-verified"
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {m.site_name} · Within {m.site_radius_meters}m of site
                          </span>
                        </p>
                      </div>
                      <ChevronRight
                        className="h-5 w-5 shrink-0 text-ink-muted"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-200/80 pt-2.5">
                      <MilestoneStatusPill status={m.status} />
                      <span className="text-xs font-semibold text-accent">
                        {isPendingCapture ? "Take Photo →" : "Check Status →"}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Sent Photos */}
        <section className="space-y-3" aria-label="Recent sent photos">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-base font-semibold text-ink">
              Recent Photos Sent
            </h2>
            <Link
              href="/worker/submissions"
              className="text-xs font-semibold text-accent hover:underline"
            >
              View all &rarr;
            </Link>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-surface/60 p-6 text-center text-sm text-ink-secondary">
              No photos sent yet. Your sent photos and approval updates will
              appear here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {item.milestoneTitle}
                      </p>
                      <p className="truncate text-xs text-ink-secondary">
                        {item.siteName} · Attempt #{item.attemptNumber}
                        {item.distanceMeters !== null
                          ? ` · ${formatDistanceCompact(item.distanceMeters, item.siteRadiusMeters)}`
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
