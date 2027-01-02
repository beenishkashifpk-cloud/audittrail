"use client";

import * as React from "react";
import dynamic from "next/dynamic";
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
  History,
  Inbox,
  MapPin,
  Plus,
  RefreshCw,
  SearchCheck,
  Sparkles,
  User,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  ManagerActionButton,
  ManagerMagnetic,
} from "./manager-interactive";
import {
  AiIntelligenceCenter,
  type IntelligenceProjectOption,
  type IntelligenceTabId,
} from "./ai-intelligence-center";
import type {
  ProjectBriefResponsePayload,
  WeeklyReportResponsePayload,
} from "@/lib/domain/ai-intelligence";
import {
  Alert,
  Badge,
  DuplicateStatusPill,
  EmptyState,
  LocalDateTime,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
  type BadgeTone,
} from "@/components/ui";
import {
  formatAiMatchLabel,
  formatAiQualityLabel,
  type AiImageQuality,
  type AiMilestoneMatch,
} from "@/lib/domain/ai-ui";

const CreateProjectModal = dynamic(
  () => import("./create-project-modal").then((m) => m.CreateProjectModal),
  { ssr: false }
);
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
    hasFailedChecks?: boolean;
    approvedSubmissions: number;
    activeProjects: number;
  };
  projects: DashboardProjectProgressItem[];
  intelligenceProjects?: IntelligenceProjectOption[];
  initialIntelligenceProjectId?: string | null;
  initialIntelligenceTab?: IntelligenceTabId;
  initialBrief?: ProjectBriefResponsePayload;
  initialWeeklyReport?: WeeklyReportResponsePayload;
  intelligenceSlot?: React.ReactNode;
  hasAnyProjects?: boolean;
  reviewItems?: DashboardReviewCardItem[];
  aiInsights?: DashboardAiInsightItem[];
  showAiInsights?: boolean;
  weatherSummary?: DashboardWeatherSummary;
  milestonesNeedingAttention: DashboardAttentionMilestoneItem[];
  recentActivity: DashboardActivityItem[];
  loadErrors?: DashboardLoadErrors;
}

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

const deadlineBadgeClasses: Record<DeadlineStatus, string> = {
  overdue: "border border-[#F5B7B1] bg-[#FEECEB] text-[#8A1B12]",
  due_soon: "border border-[#F3CF7A] bg-[#FEF7E0] text-[#78350F]",
  upcoming: "border border-[#CBD5E1] bg-[#EDF2F7] text-[#334E68]",
};

const deadlineIndicatorClasses: Record<DeadlineStatus, string> = {
  overdue: "bg-[#B42318]",
  due_soon: "bg-[#F4B740]",
  upcoming: "bg-[#64748B]",
};

function getActivityIndicator(status: string): {
  dotClass: string;
  ringClass: string;
} {
  switch (status) {
    case "approved":
      return {
        dotClass: "bg-[#0F766E]",
        ringClass: "border-[#99DFD7] bg-[#E6F4F2]",
      };
    case "rejected":
      return {
        dotClass: "bg-[#B42318]",
        ringClass: "border-[#F5B7B1] bg-[#FEECEB]",
      };
    case "submitted":
      return {
        dotClass: "bg-[#D97706]",
        ringClass: "border-[#F3CF7A] bg-[#FEF7E0]",
      };
    default:
      return {
        dotClass: "bg-[#102A43]",
        ringClass: "border-[#CBD5E1] bg-[#EDF2F7]",
      };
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
  intelligenceProjects,
  initialIntelligenceProjectId = null,
  initialIntelligenceTab = "brief",
  initialBrief,
  initialWeeklyReport,
  intelligenceSlot,
  hasAnyProjects = false,
  reviewItems = [],
  aiInsights = [],
  showAiInsights = false,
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

  const hasVerificationFailure =
    metrics.hasFailedChecks ??
    reviewItems.some((item) => item.systemVerificationStatus === "failed");
  const itemsToCheckAccentClass =
    !loadErrors?.submissions && metrics.itemsToCheck > 0
      ? hasVerificationFailure
        ? "manager-kpi-accent-danger"
        : "manager-kpi-accent-warning"
      : "manager-kpi-accent-neutral";

  return (
    <ManagerShell
      pageTitle="Manager Dashboard"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={metrics.needsReview}
      headerAction={
        <ManagerActionButton
          size="sm"
          tone="amber"
          beam
          shimmer
          magnetic
          onClick={() => setCreateOpen(true)}
          aria-label="New Project"
          className="h-10 min-w-[40px] px-3 text-xs sm:px-4 sm:text-sm"
        >
          <Plus className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
        </ManagerActionButton>
      }
    >
      <div className="flex flex-col gap-5 sm:gap-6">
        {/* Section A — Workspace Summary Strip */}
        <section
          aria-label="Dashboard introduction"
          className="manager-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,42,67,0.04)] sm:px-5"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              aria-hidden="true"
              className="hidden h-2 w-2 rounded-full bg-[#0F766E] sm:inline-block"
            />
            <p className="text-sm font-medium text-[#334E68]">
              A quick view of your projects and tasks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showAiInsights && (intelligenceSlot || initialBrief) && (
              <a
                href="#project-intelligence"
                className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs sm:text-sm"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Intelligence Center</span>
              </a>
            )}
            {!loadErrors?.milestones && metrics.needsReview > 0 ? (
              <ManagerMagnetic>
                <Link
                  href="/manager/reviews?status=pending_review"
                  className="manager-btn-amber manager-btn-beam manager-btn-shimmer inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold text-[#102A43] sm:text-sm"
                >
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Review {pluralize(metrics.needsReview, "photo")}</span>
                </Link>
              </ManagerMagnetic>
            ) : !loadErrors?.milestones ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#99DFD7] bg-[#E6F4F2] px-3 py-1 text-xs font-semibold text-[#0B5F59]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                All photos reviewed
              </span>
            ) : null}
          </div>
        </section>

        {hasLoadError && (
          <Alert tone="danger" title="Some information couldn't load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Part of your dashboard could not be loaded right now. Try
                refreshing in a moment.
              </span>
              <ManagerActionButton
                type="button"
                tone="glass"
                size="xs"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </ManagerActionButton>
            </div>
          </Alert>
        )}

        {/* Section B — KPI / Statistics Cards (Semantic Accents + Tinted Action Footers) */}
        <section
          aria-label="Overview summary"
          className="manager-no-print grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {/* KPI 1: Needs Your Review — Amber Accent */}
          <Link
            href="/manager/reviews?status=pending_review"
            className="manager-kpi-card-interactive manager-kpi-accent-amber group flex h-full flex-col justify-between"
          >
            <div className="p-5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <h2 className="min-h-[2rem] text-xs leading-4 font-bold tracking-[0.04em] text-[#334E68] uppercase">
                    Needs Your Review
                  </h2>
                  <p className="telemetry text-3xl leading-none font-bold tracking-tight text-[#102A43]">
                    {loadErrors?.milestones ? "—" : metrics.needsReview}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#F3CF7A] bg-[#FEF6DF] text-[#92400E]"
                >
                  <ClipboardCheck className="h-[18px] w-[18px] stroke-[2]" />
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#486581]">
                Site photos waiting for you to check
              </p>
            </div>
            <div className="manager-kpi-footer flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0B5F59]">
                Review photos
              </span>
              <span
                aria-hidden="true"
                className="text-xs font-medium text-[#486581] transition-colors group-hover:text-[#0B5F59]"
              >
                Pending list
              </span>
            </div>
          </Link>

          {/* KPI 2: Items to Check — Dynamic Warning / Error Accent */}
          <Link
            href="/manager/reviews?checks=attention"
            className={`manager-kpi-card-interactive ${itemsToCheckAccentClass} group flex h-full flex-col justify-between`}
          >
            <div className="p-5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <h2 className="min-h-[2rem] text-xs leading-4 font-bold tracking-[0.04em] text-[#334E68] uppercase">
                    Items to Check
                  </h2>
                  <p
                    className={`telemetry text-3xl leading-none font-bold tracking-tight ${
                      !loadErrors?.submissions && metrics.itemsToCheck > 0
                        ? hasVerificationFailure
                          ? "text-[#8A1B12]"
                          : "text-[#78350F]"
                        : "text-[#102A43]"
                    }`}
                  >
                    {loadErrors?.submissions ? "—" : metrics.itemsToCheck}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                    !loadErrors?.submissions && metrics.itemsToCheck > 0
                      ? hasVerificationFailure
                        ? "border-[#F5B7B1] bg-[#FEECEB] text-[#B42318]"
                        : "border-[#F3CF7A] bg-[#FEF7E0] text-[#B45309]"
                      : "border-[#CBD5E1] bg-[#EDF2F7] text-[#486581]"
                  }`}
                >
                  <SearchCheck className="h-[18px] w-[18px] stroke-[2]" />
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#486581]">
                Location or repeat-photo warnings
              </p>
            </div>
            <div className="manager-kpi-footer flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0B5F59]">
                View warnings
              </span>
              <span
                aria-hidden="true"
                className="text-xs font-medium text-[#486581] transition-colors group-hover:text-[#0B5F59]"
              >
                Needs a look
              </span>
            </div>
          </Link>

          {/* KPI 3: Approved Submissions — Teal Accent */}
          <Link
            href="/manager/reviews?status=approved"
            className="manager-kpi-card-interactive manager-kpi-accent-teal group flex h-full flex-col justify-between"
          >
            <div className="p-5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <h2 className="min-h-[2rem] text-xs leading-4 font-bold tracking-[0.04em] text-[#334E68] uppercase">
                    Approved Submissions
                  </h2>
                  <p className="telemetry text-3xl leading-none font-bold tracking-tight text-[#102A43]">
                    {loadErrors?.milestones ? "—" : metrics.approvedSubmissions}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#99DFD7] bg-[#E6F4F2] text-[#0F766E]"
                >
                  <CheckCircle2 className="h-[18px] w-[18px] stroke-[2]" />
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#486581]">
                Completed tasks you approved
              </p>
            </div>
            <div className="manager-kpi-footer flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0B5F59]">
                View approved
              </span>
              <span
                aria-hidden="true"
                className="text-xs font-medium text-[#486581] transition-colors group-hover:text-[#0B5F59]"
              >
                Approved work
              </span>
            </div>
          </Link>

          {/* KPI 4: Active Projects — Navy Accent */}
          <Link
            href="/manager/projects"
            className="manager-kpi-card-interactive manager-kpi-accent-navy group flex h-full flex-col justify-between"
          >
            <div className="p-5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <h2 className="min-h-[2rem] text-xs leading-4 font-bold tracking-[0.04em] text-[#334E68] uppercase">
                    Active Projects
                  </h2>
                  <p className="telemetry text-3xl leading-none font-bold tracking-tight text-[#102A43]">
                    {loadErrors?.projects ? "—" : metrics.activeProjects}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#BCCCDC] bg-[#EDF2F7] text-[#102A43]"
                >
                  <FolderKanban className="h-[18px] w-[18px] stroke-[2]" />
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#486581]">
                Projects currently in progress
              </p>
            </div>
            <div className="manager-kpi-footer flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-semibold text-[#102A43] transition-colors group-hover:text-[#0B5F59]">
                View projects
              </span>
              <span
                aria-hidden="true"
                className="text-xs font-medium text-[#486581] transition-colors group-hover:text-[#0B5F59]"
              >
                All projects
              </span>
            </div>
          </Link>
        </section>

        {/* Section C — Balanced Two-Column Enterprise Workspace Grid (No Stretched Empty Boxes) */}
        <div className="manager-no-print grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          {/* LEFT COLUMN (xl:col-span-7): Project Progress + Milestones Needing Attention + Weather & Delays */}
          <div className="flex flex-col gap-6 xl:col-span-7">
            {/* 1. Project Progress Panel */}
            <section
              aria-labelledby="heading-project-progress"
              className="manager-section-panel"
            >
              <div className="manager-section-header flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#102A43]"
                  >
                    <FolderKanban className="h-4 w-4" />
                  </span>
                  <h2
                    id="heading-project-progress"
                    className="font-headline text-base font-bold text-[#102A43]"
                  >
                    Project Progress
                  </h2>
                  {!loadErrors?.projects && projects.length > 0 && (
                    <span className="telemetry rounded-full border border-[#CBD5E1] bg-white px-2 py-0.5 text-xs font-semibold text-[#334E68]">
                      {projects.length}
                    </span>
                  )}
                </div>
                {projects.length > 0 && (
                  <Link
                    href="/manager/projects"
                    className="-mx-1.5 manager-btn-tertiary min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
                  >
                    View all
                  </Link>
                )}
              </div>

              <div className="p-4 sm:p-5">
                {loadErrors?.projects || loadErrors?.milestones ? (
                  <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#486581]">
                    Project progress could not be loaded right now. Use Refresh
                    above to try again.
                  </p>
                ) : projects.length === 0 ? (
                  <EmptyState
                    icon={<FolderPlus className="h-5 w-5" />}
                    title="No active projects yet."
                    description="Create a project to start tracking milestones and photo evidence."
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <ManagerActionButton
                          size="sm"
                          tone="amber"
                          beam
                          shimmer
                          magnetic
                          onClick={() => setCreateOpen(true)}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          New Project
                        </ManagerActionButton>
                        {hasAnyProjects && (
                          <Link
                            href="/manager/projects"
                            className="manager-btn-glass backdrop-blur-[8px] inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold text-[#102A43]"
                          >
                            View projects
                          </Link>
                        )}
                      </div>
                    }
                    className="py-6"
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-3.5">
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
                          className="manager-project-card flex flex-col justify-between p-4"
                        >
                          <div className="space-y-3">
                            {/* Title + Code + Status */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="min-w-0 font-headline text-[15px] leading-snug font-bold text-[#102A43]">
                                    <Link
                                      href={`/manager/projects/${project.id}`}
                                      className="break-words transition-colors hover:text-[#0F766E]"
                                    >
                                      {project.name}
                                    </Link>
                                  </h3>
                                  {project.code && (
                                    <span className="telemetry shrink-0 rounded border border-[#CBD5E1] bg-[#F1F5F9] px-1.5 py-0.5 text-xs font-semibold text-[#334E68]">
                                      {project.code}
                                    </span>
                                  )}
                                </div>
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

                            {/* Recessed Progress Box */}
                            <div className="space-y-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                              <div className="flex items-center justify-between gap-3 text-xs">
                                <span className="font-medium text-[#334E68]">
                                  {project.completedMilestones} of{" "}
                                  {pluralize(
                                    project.totalMilestones,
                                    "milestone"
                                  )}{" "}
                                  completed
                                </span>
                                <span className="telemetry text-sm font-bold text-[#102A43]">
                                  {pct}%
                                </span>
                              </div>

                              <div
                                role="progressbar"
                                aria-label={`${project.name} progress`}
                                aria-valuenow={pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="manager-progress-track h-2.5 w-full"
                              >
                                <div
                                  className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Compact Metadata + View Project Action */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#486581]">
                              <span className="inline-flex items-center gap-1 font-medium">
                                <MapPin
                                  className="h-3.5 w-3.5 text-[#486581]"
                                  aria-hidden="true"
                                />
                                {pluralize(project.siteCount, "site")}
                              </span>

                              {project.nextDueAt ? (
                                <span className="inline-flex items-center gap-1">
                                  <CalendarClock
                                    className="h-3.5 w-3.5 text-[#486581]"
                                    aria-hidden="true"
                                  />
                                  <LocalDateTime
                                    iso={project.nextDueAt}
                                    variant="shortDate"
                                    prefix="Next due "
                                    className="telemetry font-medium text-[#334E68]"
                                  />
                                </span>
                              ) : project.totalMilestones > 0 ? (
                                <span className="font-semibold text-[#0F766E]">
                                  All milestones approved
                                </span>
                              ) : (
                                <span>No milestones added yet</span>
                              )}

                              {pendingCount > 0 && (
                                <Link
                                  href={`/manager/reviews?status=pending_review&projectId=${project.id}`}
                                  className="manager-chip inline-flex min-h-[28px] items-center rounded-full border border-[#F3CF7A] bg-[#FEF7E0] px-2.5 py-1 text-xs font-semibold text-[#78350F] hover:bg-[#FCEFC7]"
                                >
                                  {pluralize(pendingCount, "photo")} to review
                                </Link>
                              )}
                            </div>

                            <Link
                              href={`/manager/projects/${project.id}`}
                              className="manager-btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-[#102A43]"
                            >
                              <span>View project</span>
                              <ArrowRight
                                className="manager-arrow-right h-3.5 w-3.5"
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
            </section>

            {/* 2. Milestones Needing Attention (Sized strictly to actual content — zero blank void) */}
            <section
              aria-labelledby="heading-milestones-attention"
              className="manager-support-card"
            >
              <div className="manager-section-header flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#102A43]"
                  >
                    <CalendarClock className="h-4 w-4" />
                  </span>
                  <h2
                    id="heading-milestones-attention"
                    className="font-headline text-base font-bold text-[#102A43]"
                  >
                    Milestones Needing Attention
                  </h2>
                </div>
                {milestonesNeedingAttention.length > 0 && (
                  <Link
                    href="/manager/projects"
                    className="-mx-1.5 manager-btn-tertiary min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
                  >
                    View all milestones
                  </Link>
                )}
              </div>

              <div className="p-4 sm:p-5">
                {loadErrors?.milestones ? (
                  <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#486581]">
                    Milestone deadlines could not be loaded right now. Use
                    Refresh above to try again.
                  </p>
                ) : milestonesNeedingAttention.length === 0 ? (
                  <EmptyState
                    icon={<CalendarClock className="h-5 w-5" />}
                    title="No milestones need attention right now."
                    description="Upcoming project deadlines will appear here when milestones are added."
                    className="py-5"
                  />
                ) : (
                  <div className="divide-y divide-[#E2E8F0]">
                    {milestonesNeedingAttention.map((milestone) => {
                      const deadlineStatus =
                        nowMs !== null
                          ? classifyMilestoneDeadline(milestone.dueAt, nowMs)
                          : null;

                      return (
                        <div
                          key={milestone.id}
                          className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <span
                              aria-hidden="true"
                              className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                                deadlineStatus
                                  ? deadlineIndicatorClasses[deadlineStatus]
                                  : "bg-[#64748B]"
                              }`}
                            />
                            <div className="min-w-0">
                              <Link
                                href={`/manager/projects/${milestone.projectId}`}
                                className="block truncate text-sm font-semibold text-[#102A43] transition-colors hover:text-[#0F766E]"
                              >
                                {milestone.title}
                              </Link>
                              <p className="mt-0.5 truncate text-xs text-[#486581]">
                                {milestone.projectName}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-5.5 sm:pl-0">
                            <span className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5">
                              <LocalDateTime
                                iso={milestone.dueAt}
                                variant="shortDate"
                                prefix="Due "
                                className="telemetry text-xs font-medium text-[#334E68]"
                              />
                            </span>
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

            {/* 3. Weather & Delays Supporting Card */}
            <section
              aria-labelledby="heading-weather-delays"
              className="manager-support-card"
            >
              <div className="manager-section-header flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#99DFD7] bg-[#E6F4F2] text-[#0F766E]"
                  >
                    <CloudRain className="h-4 w-4" />
                  </span>
                  <h2
                    id="heading-weather-delays"
                    className="font-headline text-base font-bold text-[#102A43]"
                  >
                    Weather &amp; Delays
                  </h2>
                </div>
                <span className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#334E68]">
                  {effectiveWeather.lateFeeEnabledProjects > 0
                    ? `${pluralize(effectiveWeather.lateFeeEnabledProjects, "project")} with late fees`
                    : "Rain notes only"}
                </span>
              </div>

              <div className="p-4 sm:p-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2">
                  <div className="flex h-full flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                      Days Checked
                    </p>
                    <p className="telemetry mt-1.5 text-2xl leading-none font-bold text-[#102A43]">
                      {effectiveWeather.evaluatedCount}
                    </p>
                    <p className="mt-1 text-xs text-[#486581]">
                      Saved weather checks
                    </p>
                  </div>

                  <div className="flex h-full flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                      Rain Delay Days
                    </p>
                    <p className="telemetry mt-1.5 text-2xl leading-none font-bold text-[#0F766E]">
                      {effectiveWeather.rainExemptDays}
                    </p>
                    <p className="mt-1 text-xs text-[#486581]">
                      Heavy rain excused
                    </p>
                  </div>

                  <div className="flex h-full flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                      Needs Review
                    </p>
                    <p className="telemetry mt-1.5 text-2xl leading-none font-bold text-[#102A43]">
                      {effectiveWeather.awaitingReviewCount}
                    </p>
                    <p className="mt-1 text-xs text-[#486581]">
                      Waiting for you
                    </p>
                  </div>

                  <div className="flex h-full flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                      Late Fees
                    </p>
                    <p className="mt-1.5 text-sm leading-tight font-bold text-[#102A43]">
                      {effectiveWeather.lateFeeEnabledProjects > 0
                        ? "Turned on"
                        : "Turned off"}
                    </p>
                    <p className="mt-1 text-xs text-[#486581]">
                      {effectiveWeather.lateFeeEnabledProjects > 0
                        ? "Active on some projects"
                        : "No fees charged"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="manager-kpi-footer flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                <span className="hidden text-xs font-medium text-[#486581] sm:inline">
                  Weather &amp; delay records
                </span>
                <Link
                  href="/manager/penalties"
                  className="-mx-1.5 manager-btn-tertiary min-h-[32px] gap-1 rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
                >
                  <span>Open Delays &amp; Weather</span>
                  <ArrowRight className="manager-arrow-right h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (xl:col-span-5): Recent Photo Submissions + AI Photo Insights */}
          <div className="flex flex-col gap-6 xl:col-span-5">
            {/* 1. Recent Photo Submissions Panel */}
            <section
              aria-labelledby="heading-submissions-review"
              className="manager-section-panel"
            >
              <div className="manager-section-header flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#102A43]"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                  </span>
                  <h2
                    id="heading-submissions-review"
                    className="font-headline text-base font-bold text-[#102A43]"
                  >
                    Recent Photo Submissions
                  </h2>
                  {!loadErrors?.submissions && metrics.needsReview > 0 && (
                    <span className="telemetry rounded-full border border-[#F3CF7A] bg-[#FEF7E0] px-2 py-0.5 text-xs font-semibold text-[#78350F]">
                      {metrics.needsReview} waiting
                    </span>
                  )}
                </div>
                <Link
                  href="/manager/reviews"
                  className="-mx-1.5 manager-btn-tertiary min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
                >
                  Open all
                </Link>
              </div>

              <div className="p-4 sm:p-5">
                {loadErrors?.submissions ? (
                  <p className="rounded-lg bg-[#F5F7FA] px-4 py-6 text-center text-sm text-[#486581]">
                    Recent submissions could not be loaded right now. Use
                    Refresh above to try again.
                  </p>
                ) : reviewItems.length === 0 ? (
                  <EmptyState
                    icon={<Inbox className="h-5 w-5" />}
                    title="No photo submissions yet."
                    description="When assigned workers upload site photos, they appear here for you to check."
                    className="py-5"
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-3.5">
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
                          className="manager-review-card flex flex-col justify-between"
                        >
                          {/* Group 1 & 2: Project/Milestone Identity + Automated System Checks */}
                          <div className="space-y-3 p-4">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <h3 className="text-sm leading-snug font-bold text-[#102A43]">
                                  <Link
                                    href={`/manager/reviews/${item.id}`}
                                    className="line-clamp-2 break-words transition-colors hover:text-[#0F766E]"
                                  >
                                    {item.milestoneTitle}
                                  </Link>
                                </h3>
                                <p className="mt-0.5 truncate text-xs font-medium text-[#486581]">
                                  {item.projectName} · {item.siteName}
                                </p>
                              </div>
                              <SubmissionReviewStatusPill
                                status={item.reviewStatus}
                              />
                            </div>

                            {/* Automated Location & Photo Checks Box */}
                            <div
                              role="group"
                              aria-label="Automated location and photo checks"
                              className="space-y-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                            >
                              <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                                Automated Checks
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <SystemVerificationPill
                                  status={item.systemVerificationStatus}
                                  detail={gpsDetail}
                                />
                                <DuplicateStatusPill
                                  status={item.duplicateStatus}
                                />
                              </div>
                            </div>
                          </div>

                          {/* Group 3: Worker/Upload Metadata + One Clear Primary Action */}
                          <div className="manager-review-card-footer flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                            <div className="min-w-0 text-xs text-[#486581]">
                              <span className="inline-flex items-center gap-1 font-medium text-[#334E68]">
                                <User
                                  className="h-3.5 w-3.5 text-[#486581]"
                                  aria-hidden="true"
                                />
                                {item.workerName}
                              </span>
                              <span className="telemetry block text-xs text-[#486581]">
                                Upload #{item.attemptNumber} ·{" "}
                                <LocalDateTime
                                  iso={item.receivedAt}
                                  variant="shortDate"
                                />
                              </span>
                            </div>

                            <Link
                              href={`/manager/reviews/${item.id}`}
                              className={
                                item.reviewStatus === "pending_review"
                                  ? "manager-btn-amber manager-btn-shimmer inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-[#102A43]"
                                  : "manager-btn-secondary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-[#102A43]"
                              }
                            >
                              <span>
                                {item.reviewStatus === "pending_review"
                                  ? "Review submission"
                                  : "View submission"}
                              </span>
                              <ArrowRight
                                className="manager-arrow-right h-3.5 w-3.5"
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
            </section>

            {/* 2. AI Photo Insights (Restrained Navy Header + Slate-Tinted Advisory Body) */}
            {showAiInsights && (
            <section
              aria-labelledby="heading-ai-insights"
              className="manager-ai-card"
            >
              <div className="manager-ai-header flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="h-4 w-4 text-[#F4B740]"
                    aria-hidden="true"
                  />
                  <h2
                    id="heading-ai-insights"
                    className="font-headline text-base font-bold text-white"
                  >
                    AI Photo Insights
                  </h2>
                </div>
                <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-[#F8FAFC]">
                  Advice only
                </span>
              </div>

              <div className="space-y-3.5 p-4 sm:p-5">
                {aiInsights.length === 0 ? (
                  <div className="rounded-lg border border-[#CBD5E1] bg-white p-4 text-xs leading-relaxed text-[#334E68]">
                    <p className="font-semibold text-[#102A43]">
                      No saved AI photo notes yet
                    </p>
                    <p className="mt-1 text-[#486581]">
                      Open any photo in Evidence Review to see optional AI notes
                      about what appears in the picture.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {aiInsights.map((insight) => (
                      <article
                        key={insight.id}
                        className="space-y-2.5 rounded-lg border border-[#CBD5E1] bg-white p-3.5 shadow-[0_1px_2px_rgba(16,42,67,0.04)]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge tone={getAiMatchTone(insight.milestoneMatch)}>
                            {formatAiMatchLabel(insight.milestoneMatch)}
                          </Badge>
                          <span className="telemetry rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#334E68]">
                            Photo quality:{" "}
                            {formatAiQualityLabel(insight.imageQuality)}
                          </span>
                        </div>

                        <div>
                          <h3 className="line-clamp-2 break-words text-sm leading-snug font-bold text-[#102A43]">
                            {insight.milestoneTitle}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-[#486581]">
                            {insight.projectName}
                          </p>
                        </div>

                        <p className="line-clamp-2 text-xs leading-relaxed text-[#334E68]">
                          {insight.explanation}
                        </p>

                        <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-2">
                          <LocalDateTime
                            iso={insight.createdAt}
                            variant="shortDate"
                            prefix="Checked "
                            className="telemetry text-xs text-[#486581]"
                          />
                          <Link
                            href={`/manager/reviews/${insight.submissionId}`}
                            className="-mx-1.5 manager-btn-tertiary min-h-[32px] gap-1 rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
                          >
                            <span>Inspect photo</span>
                            <ArrowRight
                              className="manager-arrow-right h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                <p className="border-t border-[#CBD5E1] pt-3 text-xs leading-relaxed text-[#334E68]">
                  AI gives helpful notes only — it does not confirm site
                  location or final work quality. Always review and decide
                  yourself.
                </p>
              </div>
            </section>
            )}
          </div>
        </div>

        {/* Section C-2 — Manager AI Intelligence Center (Progress Brief · Assistant · Weekly Report) */}
        {intelligenceSlot ??
          (showAiInsights && initialBrief && initialWeeklyReport ? (
            <AiIntelligenceCenter
              projects={
                intelligenceProjects ??
                projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))
              }
              initialProjectId={initialIntelligenceProjectId}
              initialTab={initialIntelligenceTab}
              initialBrief={initialBrief}
              initialWeeklyReport={initialWeeklyReport}
            />
          ) : null)}

        {/* Section D — Recent Activity (Balanced Full-Width Bottom Activity Feed) */}
        <section
          aria-labelledby="heading-recent-activity"
          className="manager-support-card manager-no-print"
        >
          <div className="manager-section-header flex items-center justify-between gap-3 px-5 py-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#102A43]"
              >
                <History className="h-4 w-4" />
              </span>
              <h2
                id="heading-recent-activity"
                className="font-headline text-base font-bold text-[#102A43]"
              >
                Recent Activity
              </h2>
            </div>
            {recentActivity.length > 0 && (
              <Link
                href="/manager/reviews"
                className="-mx-1.5 manager-btn-tertiary min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:text-[#0B5F59] hover:underline"
              >
                View all
              </Link>
            )}
          </div>

          <div className="p-4 sm:p-5">
            {loadErrors?.history ? (
              <p className="rounded-lg bg-[#F5F7FA] px-4 py-5 text-center text-sm text-[#486581]">
                Recent activity could not be loaded right now. Use Refresh above
                to try again.
              </p>
            ) : recentActivity.length === 0 ? (
              <p className="text-sm text-[#486581]">
                No recent activity yet. Updates will appear here once your team
                submits or reviews photos.
              </p>
            ) : (
              <ul className="divide-y divide-[#E2E8F0]">
                {recentActivity.slice(0, 5).map((act) => {
                  const indicator = getActivityIndicator(act.newStatus);
                  return (
                    <li
                      key={act.id}
                      className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${indicator.ringClass}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${indicator.dotClass}`}
                          />
                        </span>
                        <p className="text-sm leading-snug font-medium text-[#102A43]">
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
                        className="telemetry shrink-0 pl-7.5 text-xs text-[#486581] sm:pl-0"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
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
