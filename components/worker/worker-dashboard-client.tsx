"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { WorkerShell } from "@/components/layout";
import { WorkerTaskAssistant } from "./worker-task-assistant";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  LocalDateTime,
  MilestoneStatusPill,
  SubmissionReviewStatusPill,
} from "@/components/ui";
import {
  formatWorkerDistanceSummary,
  sanitizeWorkerRetakeNote,
} from "@/lib/domain/display-text";
import type {
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

type TaskFilter = "all" | "pending" | "rejected" | "submitted" | "approved";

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
  projectName?: string;
  siteName: string;
  attemptNumber: number;
  receivedAt: string;
  distanceMeters: number | null;
  siteRadiusMeters: number | null;
  locationStatus?: LocationStatus;
  signedImageUrl?: string | null;
  systemVerificationStatus: SystemVerificationStatus;
  reviewStatus: SubmissionReviewStatus;
}

export interface WorkerDashboardClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  milestones: WorkerAssignedMilestone[];
  history: WorkerSubmissionHistoryItem[];
  aiEnabled?: boolean;
  loadError?: boolean;
}

export function WorkerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  milestones,
  history,
  aiEnabled = false,
  loadError = false,
}: WorkerDashboardClientProps) {
  const router = useRouter();
  const [filter, setFilter] = React.useState<TaskFilter>("all");
  const nowMs = React.useSyncExternalStore(
    subscribeNow,
    getClientMinuteMs,
    getServerMinuteMs
  );

  const rejectedMilestones = milestones.filter((m) => m.status === "rejected");
  const todoMilestones = milestones.filter((m) => m.status === "pending");
  const waitingMilestones = milestones.filter((m) => m.status === "submitted");
  const approvedMilestones = milestones.filter((m) => m.status === "approved");

  // Default priority order when viewing All:
  // 1. Retake ("Redo") -> 2. Needs new photo ("To do") -> 3. Sent -> 4. Done
  const prioritizedOtherTasks = React.useMemo(() => {
    switch (filter) {
      case "rejected":
        return [];
      case "pending":
        return todoMilestones;
      case "submitted":
        return waitingMilestones;
      case "approved":
        return approvedMilestones;
      case "all":
      default:
        return [...todoMilestones, ...waitingMilestones, ...approvedMilestones];
    }
  }, [filter, todoMilestones, waitingMilestones, approvedMilestones]);

  const showRedoSection =
    (filter === "all" || filter === "rejected") && rejectedMilestones.length > 0;

  const isPastDue = (dueAt: string, status: MilestoneStatus) =>
    nowMs !== null &&
    (status === "pending" || status === "rejected") &&
    new Date(dueAt).getTime() < nowMs;

  const filterTabs: Array<{
    id: TaskFilter;
    label: string;
    count: string | number;
    tone: "navy" | "amber" | "danger" | "teal";
  }> = [
    {
      id: "all",
      label: "All",
      count: loadError ? "—" : milestones.length,
      tone: "navy",
    },
    {
      id: "pending",
      label: "To do",
      count: loadError ? "—" : todoMilestones.length,
      tone: "navy",
    },
    {
      id: "rejected",
      label: "Redo",
      count: loadError ? "—" : rejectedMilestones.length,
      tone: "danger",
    },
    {
      id: "submitted",
      label: "Sent",
      count: loadError ? "—" : waitingMilestones.length,
      tone: "amber",
    },
    {
      id: "approved",
      label: "Done",
      count: loadError ? "—" : approvedMilestones.length,
      tone: "teal",
    },
  ];

  const getFilteredEmptyState = () => {
    if (milestones.length === 0) {
      return {
        title: "No tasks yet",
        description: "No tasks yet. Ask your manager.",
        done: false,
      };
    }
    switch (filter) {
      case "pending":
        return {
          title: "No new photo tasks",
          description: "All open tasks already have photos sent.",
          done: false,
        };
      case "rejected":
        return {
          title: "No retake requests",
          description: "None of your tasks need a new photo right now.",
          done: true,
        };
      case "submitted":
        return {
          title: "Nothing waiting for review",
          description: "All sent photos have already been checked.",
          done: false,
        };
      case "approved":
        return {
          title: "No completed tasks yet",
          description: "Tasks approved by your manager will appear here.",
          done: false,
        };
      default:
        return {
          title: "All caught up!",
          description: "All assigned tasks are done.",
          done: true,
        };
    }
  };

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

        {/* Interactive Field Filter Tabs (horizontally scrollable on narrow screens) */}
        <section aria-label="Filter tasks by status" className="-mx-1 px-1">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "border-[#102A43] bg-[#102A43] text-white shadow-xs"
                      : "border-[#D9E2EC] bg-white text-[#102A43] hover:border-[#102A43]"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`telemetry rounded-full px-2 py-0.5 text-xs font-bold ${
                      active
                        ? "bg-[#F4B740] text-[#102A43]"
                        : tab.tone === "danger" &&
                          typeof tab.count === "number" &&
                          tab.count > 0
                        ? "bg-[#FEECEB] text-[#8A1B12]"
                        : tab.tone === "teal" &&
                          typeof tab.count === "number" &&
                          tab.count > 0
                        ? "bg-[#E6F4F2] text-[#0B5F59]"
                        : "bg-[#EDF2F7] text-[#334E68]"
                    }`}
                  >
                    {tab.id === "pending" ? (
                      <>{loadError ? "—" : todoMilestones.length}</>
                    ) : tab.id === "rejected" ? (
                      <>{loadError ? "—" : rejectedMilestones.length}</>
                    ) : tab.id === "submitted" ? (
                      <>{loadError ? "—" : waitingMilestones.length}</>
                    ) : tab.id === "approved" ? (
                      <>{loadError ? "—" : approvedMilestones.length}</>
                    ) : (
                      <>{loadError ? "—" : milestones.length}</>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Priority Section 1: Retake Requests ("Redo") */}
        {showRedoSection && (
          <section className="space-y-3" aria-label="Tasks needing a retake photo">
            <h2 className="font-headline text-base font-bold text-[#102A43]">
              Redo ({rejectedMilestones.length})
            </h2>
            {rejectedMilestones.map((m) => {
              const overdue = isPastDue(m.due_at, m.status);
              const safeManagerNote = sanitizeWorkerRetakeNote(m.review_notes);
              return (
                <article
                  key={m.milestone_id}
                  className="worker-card flex flex-col gap-3 border-l-4 border-l-[#B42318] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <MilestoneStatusPill status="rejected" />
                      {overdue && <Badge tone="danger">Past Due</Badge>}
                    </div>
                    <span className="telemetry inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-[#52677D]">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <LocalDateTime
                        iso={m.due_at}
                        variant="shortDate"
                        prefix="Due "
                      />
                    </span>
                  </div>

                  <div>
                    <h3 className="line-clamp-2 text-base font-bold leading-snug text-[#102A43]">
                      {m.title}
                    </h3>
                    <p className="mt-1 text-sm text-[#334E68]">
                      {m.project_name} · {m.site_name}
                    </p>
                  </div>

                  {safeManagerNote && (
                    <div className="rounded-lg bg-[var(--status-danger-bg)] p-3 text-sm leading-relaxed text-[var(--status-danger-ink)]">
                      <span className="font-semibold">Manager says: </span>
                      {safeManagerNote}
                    </div>
                  )}

                  <Link
                    href={`/worker/capture?milestoneId=${m.milestone_id}`}
                    className="worker-btn-amber flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Retake Photo
                  </Link>
                </article>
              );
            })}
          </section>
        )}

        {/* Section 2: Remaining Tasks for Selected Filter */}
        <section className="space-y-3" aria-label="Your current tasks">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <h2 className="font-headline text-base font-bold text-[#102A43]">
              {filter === "all"
                ? "Your Tasks"
                : filterTabs.find((t) => t.id === filter)?.label ?? "Your Tasks"}
            </h2>
            {filter !== "all" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/60 cursor-pointer"
              >
                Show all tasks
              </button>
            )}
          </div>

          {!showRedoSection && prioritizedOtherTasks.length === 0 ? (
            (() => {
              const emptyInfo = getFilteredEmptyState();
              return (
                <EmptyState
                  icon={
                    emptyInfo.done ? (
                      <CheckCircle2 className="h-5 w-5 text-verified" />
                    ) : (
                      <ClipboardList className="h-5 w-5" />
                    )
                  }
                  title={emptyInfo.title}
                  description={emptyInfo.description}
                  action={
                    filter !== "all" ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={() => setFilter("all")}
                        className="min-h-[44px]"
                      >
                        Show all tasks
                      </Button>
                    ) : undefined
                  }
                />
              );
            })()
          ) : prioritizedOtherTasks.length === 0 ? null : (
            <div className="space-y-3">
              {prioritizedOtherTasks.map((m) => {
                const isPendingCapture = m.status === "pending";
                const isSubmitted = m.status === "submitted";
                const overdue = isPastDue(m.due_at, m.status);

                return (
                  <article
                    key={m.milestone_id}
                    className={`worker-card flex flex-col gap-3 p-4 ${
                      isPendingCapture
                        ? "border-l-4 border-l-[#F4B740]"
                        : isSubmitted
                        ? "border-l-4 border-l-[#102A43]"
                        : "border-l-4 border-l-[#0F766E]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MilestoneStatusPill status={m.status} />
                        {overdue && <Badge tone="danger">Past Due</Badge>}
                      </div>
                      <span className="telemetry inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-[#52677D]">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <LocalDateTime
                          iso={m.due_at}
                          variant="shortDate"
                          prefix="Due "
                        />
                      </span>
                    </div>

                    <div>
                      <h3 className="line-clamp-2 text-base font-bold leading-snug text-[#102A43]">
                        {m.title}
                      </h3>
                      <p className="mt-1 text-sm text-[#334E68]">
                        {m.project_name}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-[#52677D]">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                          aria-hidden="true"
                        />
                        <span>
                          {m.site_name} · Within {m.site_radius_meters}m of site
                        </span>
                      </p>
                    </div>

                    <div className="border-t border-slate-200/80 pt-3">
                      {isPendingCapture ? (
                        <Link
                          href={`/worker/capture?milestoneId=${m.milestone_id}`}
                          className="worker-btn-amber flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
                        >
                          <Camera className="h-4 w-4" aria-hidden="true" />
                          Take Photo
                        </Link>
                      ) : (
                        <Link
                          href="/worker/submissions"
                          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] px-4 py-2.5 text-sm font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                        >
                          {isSubmitted ? "View Sent Photo" : "View Photo History"}
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {aiEnabled && (
          <WorkerTaskAssistant hasAssignedTasks={milestones.length > 0} />
        )}

        {/* Recent Photos (Maximum 3) */}
        <section className="space-y-3" aria-label="Recent photos">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-base font-bold text-[#102A43]">
              Recent Photos
            </h2>
            <Link
              href="/worker/submissions"
              className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 -mr-2 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/60 hover:underline"
            >
              View all &rarr;
            </Link>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-6 text-center text-sm text-[#52677D]">
              No photos sent yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {history.slice(0, 3).map((item) => (
                <Link
                  key={item.id}
                  href="/worker/submissions"
                  className="worker-card-interactive flex items-center gap-3 p-3.5"
                >
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#D9E2EC] bg-[#F5F7FA]">
                    {item.signedImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={item.signedImageUrl}
                        alt={`Photo for ${item.milestoneTitle}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Camera className="h-5 w-5 text-[#52677D]" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#102A43]">
                        {item.milestoneTitle}
                      </p>
                      <LocalDateTime
                        iso={item.receivedAt}
                        variant="shortDate"
                        className="telemetry shrink-0 text-xs text-[#52677D]"
                      />
                    </div>
                    <p className="truncate text-xs text-[#52677D]">
                      {item.siteName} ·{" "}
                      {formatWorkerDistanceSummary(
                        item.distanceMeters,
                        item.siteRadiusMeters,
                        item.locationStatus
                      )}
                    </p>
                    <div>
                      <SubmissionReviewStatusPill status={item.reviewStatus} />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </WorkerShell>
  );
}
