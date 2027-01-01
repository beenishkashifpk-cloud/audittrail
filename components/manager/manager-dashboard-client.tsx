"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FolderKanban,
  FolderPlus,
  Plus,
  RefreshCw,
  SearchCheck,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import { Alert, Button, EmptyState, LocalDateTime } from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";
import {
  classifyMilestoneDeadline,
  formatDashboardActivityMessage,
  formatDeadlineStatusLabel,
  type DeadlineStatus,
} from "@/lib/domain/manager-dashboard";
import { pluralize } from "@/lib/domain/manager-labels";

export interface DashboardProjectProgressItem {
  id: string;
  name: string;
  code: string | null;
  siteCount: number;
  totalMilestones: number;
  completedMilestones: number;
}

export interface DashboardAttentionMilestoneItem {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  dueAt: string;
}

export interface DashboardActivityItem {
  id: string;
  milestoneTitle: string;
  oldStatus: string | null;
  newStatus: string;
  actorName: string;
  isCurrentUser: boolean;
  createdAt: string;
}

export interface DashboardLoadErrors {
  projects?: boolean;
  sites?: boolean;
  milestones?: boolean;
  submissions?: boolean;
  history?: boolean;
}

export interface ManagerDashboardClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  metrics: {
    needsReview: number;
    itemsToCheck: number;
    approvedSubmissions: number;
    activeProjects: number;
  };
  projects: DashboardProjectProgressItem[];
  hasAnyProjects?: boolean;
  milestonesNeedingAttention: DashboardAttentionMilestoneItem[];
  recentActivity: DashboardActivityItem[];
  loadErrors?: DashboardLoadErrors;
}

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

const deadlineBadgeClasses: Record<DeadlineStatus, string> = {
  overdue:
    "border border-[#F6C2BE] bg-[#FEECEB] text-[#8A1B12]",
  due_soon:
    "border border-[#F4D685] bg-[#FEF7E0] text-[#78350F]",
  upcoming:
    "border border-[#D9E2EC] bg-[#EDF2F7] text-[#334E68]",
};

function getActivityDotClass(status: string): string {
  switch (status) {
    case "approved":
      return "bg-[#0F766E]";
    case "rejected":
      return "bg-[#B42318]";
    case "submitted":
      return "bg-[#F4B740]";
    default:
      return "bg-[#102A43]/50";
  }
}

export function ManagerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  metrics,
  projects,
  hasAnyProjects = false,
  milestonesNeedingAttention,
  recentActivity,
  loadErrors,
}: ManagerDashboardClientProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);

  const nowMs = React.useSyncExternalStore(
    subscribeNow,
    getClientMinuteMs,
    getServerMinuteMs
  );

  const hasLoadError = Boolean(
    loadErrors?.projects ||
      loadErrors?.sites ||
      loadErrors?.milestones ||
      loadErrors?.submissions ||
      loadErrors?.history
  );

  return (
    <ManagerShell
      pageTitle="Manager Dashboard"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={metrics.needsReview}
      headerAction={
        <Button
          size="sm"
          onClick={() => setCreateOpen(true)}
          aria-label="New Project"
          className="manager-btn-amber min-h-[38px] min-w-[38px] border-0 px-2.5 text-[#102A43] sm:min-h-[40px] sm:px-3.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Section A — Dashboard Header */}
        <section
          aria-label="Dashboard introduction"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-sm text-[#334E68]">
            A quick view of your projects and tasks.
          </p>
          {!loadErrors?.milestones && metrics.needsReview > 0 && (
            <Link
              href="/manager/reviews?status=pending_review"
              className="manager-btn-amber inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-[#102A43]"
            >
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span>Review {pluralize(metrics.needsReview, "photo")}</span>
            </Link>
          )}
        </section>

        {hasLoadError && (
          <Alert tone="danger" title="Some information couldn't load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Part of your dashboard could not be loaded right now. Try
                refreshing in a moment.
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

        {/* Section B — Overview Cards */}
        <section
          aria-label="Overview summary"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Card 1: Needs Your Review */}
          <Link
            href="/manager/reviews?status=pending_review"
            className="manager-card-interactive group flex h-full flex-col justify-between gap-4 border-t-2 border-t-[#F4B740] p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#102A43]">
                  Needs Your Review
                </h2>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    metrics.needsReview > 0
                      ? "bg-[#FEF6DF] text-[#78350F]"
                      : "bg-[#EDF2F7] text-[#52677D]"
                  }`}
                >
                  <ClipboardCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.milestones ? "—" : metrics.needsReview}
              </p>
              <p className="text-xs text-[#52677D]">
                Evidence waiting for your decision
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
              <span>Review now</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>

          {/* Card 2: Items to Check */}
          <Link
            href="/manager/reviews?checks=attention"
            className={`manager-card-interactive group flex h-full flex-col justify-between gap-4 border-t-2 p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740] ${
              !loadErrors?.submissions && metrics.itemsToCheck > 0
                ? "border-t-[#F4B740]"
                : "border-t-[#D9E2EC]"
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#102A43]">
                  Items to Check
                </h2>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    !loadErrors?.submissions && metrics.itemsToCheck > 0
                      ? "bg-[#FEF6DF] text-[#78350F]"
                      : "bg-[#EDF2F7] text-[#52677D]"
                  }`}
                >
                  <SearchCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.submissions ? "—" : metrics.itemsToCheck}
              </p>
              <p className="text-xs text-[#52677D]">
                Location or photo checks need attention
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
              <span>View checks</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>

          {/* Card 3: Approved Submissions (informational summary) */}
          <div className="manager-card flex h-full flex-col justify-between gap-4 border-t-2 border-t-[#0F766E] p-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#102A43]">
                  Approved Submissions
                </h2>
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F2] text-[#0F766E]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.milestones ? "—" : metrics.approvedSubmissions}
              </p>
              <p className="text-xs text-[#52677D]">
                Evidence you have approved
              </p>
            </div>
          </div>

          {/* Card 4: Active Projects */}
          <Link
            href="/manager/projects"
            className="manager-card-interactive group flex h-full flex-col justify-between gap-4 border-t-2 border-t-[#102A43] p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-[#102A43]">
                  Active Projects
                </h2>
                <span
                  aria-hidden="true"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EDF2F7] text-[#102A43]"
                >
                  <FolderKanban className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.projects ? "—" : metrics.activeProjects}
              </p>
              <p className="text-xs text-[#52677D]">
                Projects currently in progress
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
              <span>View projects</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>
        </section>

        {/* Sections C & D — Project Progress + Milestones Needing Attention */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Section C — Project Progress */}
          <div className="manager-card flex flex-col gap-5 p-5 lg:col-span-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-headline text-lg font-semibold text-[#102A43]">
                Project Progress
              </h2>
              {projects.length > 0 && (
                <Link
                  href="/manager/projects"
                  className="text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  View all
                </Link>
              )}
            </div>

            {loadErrors?.projects || loadErrors?.milestones ? (
              <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#52677D]">
                Project progress could not be loaded right now. Use Refresh above
                to try again.
              </p>
            ) : projects.length === 0 ? (
              <EmptyState
                icon={<FolderPlus className="h-5 w-5" />}
                title="No active projects yet."
                description="Create a project to start tracking milestones and photo evidence."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => setCreateOpen(true)}
                      className="manager-btn-amber border-0 text-[#102A43]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      New Project
                    </Button>
                    {hasAnyProjects && (
                      <Link
                        href="/manager/projects"
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D9E2EC] bg-white px-3 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                      >
                        View projects
                      </Link>
                    )}
                  </div>
                }
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {projects.map((project) => {
                  const pct =
                    project.totalMilestones > 0
                      ? Math.round(
                          (project.completedMilestones /
                            project.totalMilestones) *
                            100
                        )
                      : 0;
                  return (
                    <div
                      key={project.id}
                      className="space-y-2.5 py-4 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-sm font-semibold text-[#102A43]">
                            {project.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#52677D]">
                            {project.code ? `${project.code} · ` : ""}
                            {pluralize(project.siteCount, "site")}
                          </p>
                        </div>
                        <Link
                          href={`/manager/projects/${project.id}`}
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                        >
                          <span>View project</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#334E68]">
                          {project.completedMilestones} of{" "}
                          {pluralize(project.totalMilestones, "milestone")}{" "}
                          completed
                        </span>
                        <span className="telemetry font-semibold text-[#102A43]">
                          {pct}%
                        </span>
                      </div>

                      <div
                        role="progressbar"
                        aria-label={`${project.name} progress`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="manager-progress-track h-2 w-full"
                      >
                        <div
                          className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section D — Milestones Needing Attention (Deadline Status ONLY) */}
          <div className="manager-card flex flex-col gap-5 p-5 lg:col-span-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-headline text-lg font-semibold text-[#102A43]">
                Milestones Needing Attention
              </h2>
              {milestonesNeedingAttention.length > 0 && (
                <Link
                  href="/manager/projects"
                  className="text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  View all milestones
                </Link>
              )}
            </div>

            {loadErrors?.milestones ? (
              <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#52677D]">
                Milestone deadlines could not be loaded right now. Use Refresh
                above to try again.
              </p>
            ) : milestonesNeedingAttention.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-5 w-5" />}
                title="No milestones need attention right now."
                description="Upcoming project deadlines will appear here when milestones are added."
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {milestonesNeedingAttention.map((milestone) => {
                  const deadlineStatus =
                    nowMs !== null
                      ? classifyMilestoneDeadline(milestone.dueAt, nowMs)
                      : null;

                  return (
                    <div
                      key={milestone.id}
                      className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/manager/projects/${milestone.projectId}`}
                          className="block truncate text-sm font-semibold text-[#102A43] transition-colors hover:text-[#0F766E]"
                        >
                          {milestone.title}
                        </Link>
                        <p className="mt-0.5 truncate text-xs text-[#52677D]">
                          {milestone.projectName}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                        <LocalDateTime
                          iso={milestone.dueAt}
                          variant="shortDate"
                          prefix="Due "
                          className="telemetry text-xs text-[#334E68]"
                        />
                        {deadlineStatus && (
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${deadlineBadgeClasses[deadlineStatus]}`}
                          >
                            {formatDeadlineStatusLabel(deadlineStatus)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Section E — Recent Activity */}
        <section className="manager-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-headline text-lg font-semibold text-[#102A43]">
              Recent Activity
            </h2>
            {recentActivity.length > 0 && (
              <Link
                href="/manager/reviews"
                className="text-xs font-semibold text-[#0F766E] hover:underline"
              >
                View all
              </Link>
            )}
          </div>

          {loadErrors?.history ? (
            <p className="mt-4 rounded-lg bg-[#F5F7FA] px-4 py-5 text-center text-sm text-[#52677D]">
              Recent activity could not be loaded right now. Use Refresh above to
              try again.
            </p>
          ) : recentActivity.length === 0 ? (
            <p className="mt-4 text-sm text-[#52677D]">
              No recent activity yet. Updates will appear here once your team
              submits or reviews evidence.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[#EDF2F7]">
              {recentActivity.slice(0, 5).map((act) => (
                <li
                  key={act.id}
                  className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${getActivityDotClass(
                        act.newStatus
                      )}`}
                    />
                    <p className="text-sm text-[#102A43]">
                      {formatDashboardActivityMessage({
                        actorName: act.actorName,
                        isCurrentUser: act.isCurrentUser,
                        milestoneTitle: act.milestoneTitle,
                        oldStatus: act.oldStatus,
                        newStatus: act.newStatus,
                      })}
                    </p>
                  </div>
                  <LocalDateTime
                    iso={act.createdAt}
                    variant="dateTime"
                    className="telemetry shrink-0 pl-4.5 text-xs text-[#52677D] sm:pl-0"
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </ManagerShell>
  );
}
