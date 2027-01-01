"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  FolderKanban,
  FolderPlus,
  Inbox,
  MapPin,
  Plus,
  RefreshCw,
  SearchCheck,
  Sparkles,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  DuplicateStatusPill,
  EmptyState,
  LocalDateTime,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
  type BadgeTone,
} from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";
import {
  formatAiMatchLabel,
  formatAiQualityLabel,
  type AiImageQuality,
  type AiMilestoneMatch,
} from "@/lib/domain/ai-evidence";
import { formatHumanDistanceAway } from "@/lib/domain/display-text";
import {
  classifyMilestoneDeadline,
  formatDashboardActivityMessage,
  formatDeadlineStatusLabel,
  type DeadlineStatus,
} from "@/lib/domain/manager-dashboard";
import {
  formatProjectStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";
import type {
  DuplicateStatus,
  LocationStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import { formatWorkerLocationLabel } from "@/lib/domain/worker-labels";

export interface DashboardProjectProgressItem {
  id: string;
  name: string;
  code: string | null;
  status?: "active" | "completed" | "archived";
  siteCount: number;
  totalMilestones: number;
  completedMilestones: number;
  pendingReviewCount?: number;
  nextDueAt?: string | null;
}

export interface DashboardReviewCardItem {
  id: string;
  shortCode: string;
  projectId: string;
  projectName: string;
  siteName: string;
  siteRadiusMeters: number | null;
  milestoneTitle: string;
  workerName: string;
  attemptNumber: number;
  receivedAt: string;
  distanceFromSiteMeters: number | null;
  locationStatus: LocationStatus;
  duplicateStatus: DuplicateStatus;
  systemVerificationStatus: SystemVerificationStatus;
  reviewStatus: SubmissionReviewStatus;
}

export interface DashboardAiInsightItem {
  id: string;
  submissionId: string;
  projectName: string;
  milestoneTitle: string;
  milestoneMatch: AiMilestoneMatch;
  imageQuality: AiImageQuality;
  explanation: string;
  createdAt: string;
}

export interface DashboardWeatherSummary {
  evaluatedCount: number;
  rainExemptDays: number;
  awaitingReviewCount: number;
  lateFeeEnabledProjects: number;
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
  reviewItems?: DashboardReviewCardItem[];
  aiInsights?: DashboardAiInsightItem[];
  weatherSummary?: DashboardWeatherSummary;
  milestonesNeedingAttention: DashboardAttentionMilestoneItem[];
  recentActivity: DashboardActivityItem[];
  loadErrors?: DashboardLoadErrors;
}

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

const deadlineBadgeClasses: Record<DeadlineStatus, string> = {
  overdue: "border border-[#F6C2BE] bg-[#FEECEB] text-[#8A1B12]",
  due_soon: "border border-[#F4D685] bg-[#FEF7E0] text-[#78350F]",
  upcoming: "border border-[#D9E2EC] bg-[#EDF2F7] text-[#334E68]",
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

function getAiMatchTone(match: AiMilestoneMatch): BadgeTone {
  switch (match) {
    case "match":
      return "verified";
    case "partial_match":
      return "warning";
    case "mismatch":
      return "danger";
    case "uncertain":
    default:
      return "neutral";
  }
}

export function ManagerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  metrics,
  projects,
  hasAnyProjects = false,
  reviewItems = [],
  aiInsights = [],
  weatherSummary,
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

  const effectiveWeather: DashboardWeatherSummary = weatherSummary ?? {
    evaluatedCount: 0,
    rainExemptDays: 0,
    awaitingReviewCount: 0,
    lateFeeEnabledProjects: 0,
  };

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

        {/* Section B — KPI / Statistics Cards (Glass-Lite Equal-Height System) */}
        <section
          aria-label="Overview summary"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {/* KPI 1: Needs Your Review */}
          <Link
            href="/manager/reviews?status=pending_review"
            className="manager-kpi-card-interactive group flex h-full flex-col justify-between p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold tracking-wide text-[#334E68] uppercase">
                  Needs Your Review
                </h2>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                    !loadErrors?.milestones && metrics.needsReview > 0
                      ? "border-[#F4D685] bg-[#FEF6DF] text-[#78350F]"
                      : "border-[#D9E2EC] bg-[#EDF2F7] text-[#52677D]"
                  }`}
                >
                  <ClipboardCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry mt-3 text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.milestones ? "—" : metrics.needsReview}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#52677D]">
                Submitted photos ready for review
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#E6ECF2]/90 pt-3">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
                Review now
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[#52677D] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]"
                aria-hidden="true"
              />
            </div>
          </Link>

          {/* KPI 2: Items to Check */}
          <Link
            href="/manager/reviews?checks=attention"
            className="manager-kpi-card-interactive group flex h-full flex-col justify-between p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold tracking-wide text-[#334E68] uppercase">
                  Items to Check
                </h2>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                    !loadErrors?.submissions && metrics.itemsToCheck > 0
                      ? "border-[#F4D685] bg-[#FEF6DF] text-[#78350F]"
                      : "border-[#D9E2EC] bg-[#EDF2F7] text-[#52677D]"
                  }`}
                >
                  <SearchCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry mt-3 text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.submissions ? "—" : metrics.itemsToCheck}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#52677D]">
                Location or photo checks flagged
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#E6ECF2]/90 pt-3">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
                View checks
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[#52677D] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]"
                aria-hidden="true"
              />
            </div>
          </Link>

          {/* KPI 3: Approved Submissions */}
          <Link
            href="/manager/reviews?status=approved"
            className="manager-kpi-card-interactive group flex h-full flex-col justify-between p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold tracking-wide text-[#334E68] uppercase">
                  Approved Submissions
                </h2>
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#B2DFD9] bg-[#E6F4F2] text-[#0F766E]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry mt-3 text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.milestones ? "—" : metrics.approvedSubmissions}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#52677D]">
                Completed milestones you verified
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#E6ECF2]/90 pt-3">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
                View approved
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[#52677D] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]"
                aria-hidden="true"
              />
            </div>
          </Link>

          {/* KPI 4: Active Projects */}
          <Link
            href="/manager/projects"
            className="manager-kpi-card-interactive group flex h-full flex-col justify-between p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold tracking-wide text-[#334E68] uppercase">
                  Active Projects
                </h2>
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#CBD5E1] bg-[#EDF2F7] text-[#102A43]"
                >
                  <FolderKanban className="h-4 w-4" />
                </span>
              </div>
              <p className="telemetry mt-3 text-3xl font-bold tracking-tight text-[#102A43]">
                {loadErrors?.projects ? "—" : metrics.activeProjects}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#52677D]">
                Workspaces currently in progress
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-[#E6ECF2]/90 pt-3">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0F766E]">
                View projects
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[#52677D] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]"
                aria-hidden="true"
              />
            </div>
          </Link>
        </section>

        {/* Section C — Primary Operational Cards: Project Cards + Evidence Review Cards */}
        <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Project Cards Column */}
          <div className="flex flex-col gap-3.5 xl:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-base font-semibold text-[#102A43]">
                  Project Progress
                </h2>
                {!loadErrors?.projects && projects.length > 0 && (
                  <span className="telemetry rounded-full bg-[#EDF2F7] px-2 py-0.5 text-xs font-semibold text-[#334E68]">
                    {projects.length}
                  </span>
                )}
              </div>
              {projects.length > 0 && (
                <Link
                  href="/manager/projects"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  <span>View all</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>

            {loadErrors?.projects || loadErrors?.milestones ? (
              <div className="manager-project-card p-5">
                <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#52677D]">
                  Project progress could not be loaded right now. Use Refresh
                  above to try again.
                </p>
              </div>
            ) : projects.length === 0 ? (
              <div className="manager-project-card p-5">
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
                  className="py-6"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-1">
                {projects.map((project) => {
                  const pct =
                    project.totalMilestones > 0
                      ? Math.round(
                          (project.completedMilestones /
                            project.totalMilestones) *
                            100
                        )
                      : 0;
                  const projectStatus = project.status ?? "active";
                  const pendingCount = project.pendingReviewCount ?? 0;

                  return (
                    <article
                      key={project.id}
                      className="manager-project-card flex h-full flex-col justify-between p-4 sm:p-5"
                    >
                      <div className="space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/manager/projects/${project.id}`}
                                className="font-headline truncate text-base font-semibold text-[#102A43] transition-colors hover:text-[#0F766E]"
                              >
                                {project.name}
                              </Link>
                              {project.code && (
                                <span className="telemetry shrink-0 rounded-md bg-[#EDF2F7] px-2 py-0.5 text-xs font-medium text-[#334E68]">
                                  {project.code}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#52677D]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin
                                  className="h-3.5 w-3.5 text-[#52677D]"
                                  aria-hidden="true"
                                />
                                {pluralize(project.siteCount, "site")}
                              </span>
                              {project.nextDueAt ? (
                                <span className="inline-flex items-center gap-1">
                                  <CalendarClock
                                    className="h-3.5 w-3.5 text-[#52677D]"
                                    aria-hidden="true"
                                  />
                                  <LocalDateTime
                                    iso={project.nextDueAt}
                                    variant="shortDate"
                                    prefix="Next due "
                                    className="telemetry"
                                  />
                                </span>
                              ) : project.totalMilestones > 0 ? (
                                <span className="font-medium text-[#0F766E]">
                                  All milestones approved
                                </span>
                              ) : (
                                <span>No milestones scheduled</span>
                              )}
                            </p>
                          </div>

                          <Badge
                            tone={
                              projectStatus === "active"
                                ? "verified"
                                : projectStatus === "completed"
                                ? "info"
                                : "neutral"
                            }
                          >
                            {formatProjectStatusLabel(projectStatus)}
                          </Badge>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-medium text-[#334E68]">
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
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3">
                        {pendingCount > 0 ? (
                          <Link
                            href={`/manager/reviews?status=pending_review&projectId=${project.id}`}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#F4D685] bg-[#FEF7E0] px-2.5 py-0.5 text-xs font-semibold text-[#78350F] transition-colors hover:bg-[#FEF0C7]"
                          >
                            <span>
                              {pluralize(pendingCount, "submission")} to review
                            </span>
                          </Link>
                        ) : (
                          <span className="text-xs text-[#52677D]">
                            No pending reviews
                          </span>
                        )}

                        <Link
                          href={`/manager/projects/${project.id}`}
                          className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#D9E2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                        >
                          <span>View project</span>
                          <ArrowRight
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Evidence Review Cards Column */}
          <div className="flex flex-col gap-3.5 xl:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-base font-semibold text-[#102A43]">
                  Submissions for Review
                </h2>
                {!loadErrors?.submissions && metrics.needsReview > 0 && (
                  <span className="telemetry rounded-full border border-[#F4D685] bg-[#FEF7E0] px-2 py-0.5 text-xs font-semibold text-[#78350F]">
                    {metrics.needsReview} pending
                  </span>
                )}
              </div>
              <Link
                href="/manager/reviews"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <span>Open all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {loadErrors?.submissions ? (
              <div className="manager-review-card p-5">
                <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#52677D]">
                  Recent submissions could not be loaded right now. Use Refresh
                  above to try again.
                </p>
              </div>
            ) : reviewItems.length === 0 ? (
              <div className="manager-review-card p-5">
                <EmptyState
                  icon={<Inbox className="h-5 w-5" />}
                  title="No photo submissions yet."
                  description="When assigned workers upload milestone photos, they appear here for review."
                  className="py-6"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-1">
                {reviewItems.map((item) => {
                  const gpsDetail =
                    item.distanceFromSiteMeters !== null &&
                    item.siteRadiusMeters !== null
                      ? formatHumanDistanceAway(
                          item.distanceFromSiteMeters,
                          item.siteRadiusMeters
                        )
                      : formatWorkerLocationLabel(item.locationStatus);

                  return (
                    <article
                      key={item.id}
                      className="manager-review-card flex h-full flex-col justify-between"
                    >
                      {/* Information Zone */}
                      <div className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[#0F766E]">
                              {item.projectName} · {item.siteName}
                            </p>
                            <Link
                              href={`/manager/reviews/${item.id}`}
                              className="mt-0.5 block truncate text-sm font-semibold text-[#102A43] transition-colors hover:text-[#0F766E]"
                            >
                              {item.milestoneTitle}
                            </Link>
                          </div>
                          <SubmissionReviewStatusPill
                            status={item.reviewStatus}
                          />
                        </div>

                        <p className="telemetry text-xs text-[#52677D]">
                          Attempt #{item.attemptNumber} · #{item.shortCode} ·{" "}
                          {item.workerName}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <SystemVerificationPill
                            status={item.systemVerificationStatus}
                            detail={gpsDetail}
                          />
                          <DuplicateStatusPill status={item.duplicateStatus} />
                        </div>
                      </div>

                      {/* Visually Separated Action Zone */}
                      <div className="manager-review-card-footer flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <LocalDateTime
                          iso={item.receivedAt}
                          variant="shortDate"
                          prefix="Sent "
                          className="telemetry text-xs text-[#52677D]"
                        />

                        {item.reviewStatus === "pending_review" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/manager/reviews/${item.id}#decision-controls`}
                              className="inline-flex min-h-[36px] items-center rounded-lg border border-[#D9E2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                            >
                              Ask for retake
                            </Link>
                            <Link
                              href={`/manager/reviews/${item.id}`}
                              className="manager-btn-amber inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#102A43]"
                            >
                              <span>Inspect &amp; approve</span>
                              <ArrowRight
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </Link>
                          </div>
                        ) : (
                          <Link
                            href={`/manager/reviews/${item.id}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D9E2EC] bg-white px-3 py-1.5 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                          >
                            <span>View submission</span>
                            <ArrowRight
                              className="h-3.5 w-3.5"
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
        </section>

        {/* Section D — Deadlines Supporting Card + Restrained AI Insight Card */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Supporting Card: Milestones Needing Attention */}
          <div className="manager-support-card flex h-full flex-col justify-between gap-4 p-5 lg:col-span-7">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-headline text-base font-semibold text-[#102A43]">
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
                  className="py-6"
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
                        className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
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
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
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
          </div>

          {/* AI / Insight Card: Subtly Distinguished Advisory Notes */}
          <div className="manager-ai-card flex h-full flex-col justify-between gap-4 p-5 lg:col-span-5">
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="h-4 w-4 text-[#102A43]"
                    aria-hidden="true"
                  />
                  <h2 className="font-headline text-base font-semibold text-[#102A43]">
                    AI Photo Insights
                  </h2>
                </div>
                <Badge tone="info">Advice only</Badge>
              </div>

              {aiInsights.length === 0 ? (
                <div className="rounded-lg border border-[#D9E2EC] bg-white/85 p-3.5 text-xs leading-relaxed text-[#334E68]">
                  <p className="font-semibold text-[#102A43]">
                    No saved AI photo checks yet
                  </p>
                  <p className="mt-1 text-[#52677D]">
                    Open any photo in Evidence Review to run an optional AI
                    visual check comparing visible site work against task
                    details.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {aiInsights.map((insight) => (
                    <div
                      key={insight.id}
                      className="rounded-lg border border-[#D9E2EC] bg-white/90 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge tone={getAiMatchTone(insight.milestoneMatch)}>
                          {formatAiMatchLabel(insight.milestoneMatch)}
                        </Badge>
                        <span className="telemetry text-xs text-[#52677D]">
                          Image: {formatAiQualityLabel(insight.imageQuality)}
                        </span>
                      </div>

                      <div>
                        <p className="truncate text-xs font-semibold text-[#102A43]">
                          {insight.milestoneTitle}
                        </p>
                        <p className="truncate text-xs text-[#52677D]">
                          {insight.projectName}
                        </p>
                      </div>

                      <p className="line-clamp-2 text-xs leading-relaxed text-[#334E68]">
                        {insight.explanation}
                      </p>

                      <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                        <LocalDateTime
                          iso={insight.createdAt}
                          variant="shortDate"
                          prefix="Checked "
                          className="telemetry text-xs text-[#52677D]"
                        />
                        <Link
                          href={`/manager/reviews/${insight.submissionId}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                        >
                          <span>Inspect photo</span>
                          <ArrowRight
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="border-t border-[#D9E2EC] pt-3 text-xs leading-relaxed text-[#52677D]">
              AI notes summarize visible photo details only and are kept separate
              from verified GPS, repeat-photo checks, and your approval decision.
            </p>
          </div>
        </section>

        {/* Section E — Supporting Cards: Recent Activity + Weather & Delay Summary */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Supporting Card: Recent Activity */}
          <div className="manager-support-card flex h-full flex-col justify-between p-5 lg:col-span-7">
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-headline text-base font-semibold text-[#102A43]">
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
                  Recent activity could not be loaded right now. Use Refresh
                  above to try again.
                </p>
              ) : recentActivity.length === 0 ? (
                <p className="mt-4 text-sm text-[#52677D]">
                  No recent activity yet. Updates will appear here once your
                  team submits or reviews evidence.
                </p>
              ) : (
                <ul className="mt-3.5 divide-y divide-[#EDF2F7]">
                  {recentActivity.slice(0, 5).map((act) => (
                    <li
                      key={act.id}
                      className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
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
            </div>
          </div>

          {/* Supporting Card: Weather & Delay Checks */}
          <div className="manager-support-card flex h-full flex-col justify-between gap-4 p-5 lg:col-span-5">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CloudRain
                    className="h-4 w-4 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <h2 className="font-headline text-base font-semibold text-[#102A43]">
                    Weather &amp; Delays
                  </h2>
                </div>
                <span className="rounded-full bg-[#EDF2F7] px-2.5 py-0.5 text-xs font-medium text-[#334E68]">
                  {effectiveWeather.lateFeeEnabledProjects > 0
                    ? `${pluralize(effectiveWeather.lateFeeEnabledProjects, "project")} with late fees`
                    : "Informational mode"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                  <p className="text-xs text-[#52677D]">Weather checks</p>
                  <p className="telemetry mt-1 text-lg font-bold text-[#102A43]">
                    {effectiveWeather.evaluatedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                  <p className="text-xs text-[#52677D]">Rain-exempt days</p>
                  <p className="telemetry mt-1 text-lg font-bold text-[#0F766E]">
                    {effectiveWeather.rainExemptDays}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                  <p className="text-xs text-[#52677D]">Needs decision</p>
                  <p className="telemetry mt-1 text-lg font-bold text-[#102A43]">
                    {effectiveWeather.awaitingReviewCount}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                  <p className="text-xs text-[#52677D]">Late-fee rules</p>
                  <p className="mt-1 text-xs font-semibold text-[#334E68]">
                    {effectiveWeather.lateFeeEnabledProjects > 0
                      ? "Enabled on select projects"
                      : "Off across projects"}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-3">
              <span className="text-xs text-[#52677D]">
                Rainfall &amp; delay assessments
              </span>
              <Link
                href="/manager/penalties"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <span>Open Delays &amp; Weather</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </ManagerShell>
  );
}
