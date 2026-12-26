"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderPlus,
  Inbox,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  MetricCard,
  MilestoneStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";
import { isMilestoneStatus, pluralize } from "@/lib/domain/manager-labels";
import type {
  MilestoneStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";

export interface DashboardProjectItem {
  id: string;
  name: string;
  code: string | null;
  status: string;
  siteCount: number;
  totalMilestones: number;
  approvedMilestones: number;
}

export interface DashboardDeadlineItem {
  id: string;
  projectId: string;
  projectName: string;
  siteName: string;
  title: string;
  dueAt: string;
  status: MilestoneStatus;
}

export interface DashboardActivityItem {
  id: string;
  milestoneTitle: string;
  oldStatus: string | null;
  newStatus: string;
  actorName: string;
  createdAt: string;
}

export interface DashboardQueueItem {
  submissionId: string;
  milestoneId: string;
  projectId: string;
  milestoneTitle: string;
  siteName: string;
  workerName: string;
  verificationStatus: SystemVerificationStatus;
  verificationDetail: string;
  reviewStatus: MilestoneStatus;
  receivedAt: string;
}

export interface ManagerDashboardClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  metrics: {
    pendingReviews: number;
    verificationFailures: number;
    similarityFlags: number;
    approvedEvidence: number;
    activeProjects: number;
    totalSites: number;
  };
  projects: DashboardProjectItem[];
  upcomingDeadlines: DashboardDeadlineItem[];
  recentActivity: DashboardActivityItem[];
  queueItems: DashboardQueueItem[];
  loadError?: boolean;
}

export function ManagerDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  metrics,
  projects,
  upcomingDeadlines,
  recentActivity,
  queueItems,
  loadError = false,
}: ManagerDashboardClientProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [verFilter, setVerFilter] = React.useState<string>("all");
  const [revFilter, setRevFilter] = React.useState<string>("all");
  const hasFilters =
    search.trim().length > 0 || verFilter !== "all" || revFilter !== "all";

  const filteredQueue = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return queueItems.filter((item) => {
      const matchesQuery =
        !q ||
        item.milestoneTitle.toLowerCase().includes(q) ||
        item.siteName.toLowerCase().includes(q) ||
        item.workerName.toLowerCase().includes(q);
      const matchesVer =
        verFilter === "all" || item.verificationStatus === verFilter;
      const matchesRev =
        revFilter === "all" || item.reviewStatus === revFilter;
      return matchesQuery && matchesVer && matchesRev;
    });
  }, [queueItems, search, verFilter, revFilter]);

  return (
    <ManagerShell
      pageTitle="Manager Dashboard"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={metrics.pendingReviews}
      headerAction={
        <Button
          size="sm"
          onClick={() => setCreateOpen(true)}
          aria-label="New Project"
          className="min-h-[38px] min-w-[38px] px-2.5 sm:min-h-[40px] sm:px-3"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Some project records could not be loaded right now. Try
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

        {/* Calm intro & quick navigation */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-secondary">
            Here is what needs your attention across your projects.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              href="/manager/reviews"
              className="rounded-lg border border-slate-200 bg-surface px-3 py-1.5 font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-subtle"
            >
              Review Queue
              {metrics.pendingReviews > 0 ? ` (${metrics.pendingReviews})` : ""}
            </Link>
            <Link
              href="/manager/projects"
              className="rounded-lg border border-slate-200 bg-surface px-3 py-1.5 font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-subtle"
            >
              Projects
            </Link>
            <Link
              href="/manager/penalties"
              className="rounded-lg border border-slate-200 bg-surface px-3 py-1.5 font-semibold text-ink transition-colors hover:border-slate-300 hover:bg-subtle"
            >
              Delays &amp; Weather
            </Link>
          </div>
        </div>

        {/* KPI Row — clickable summary cards with aligned baselines */}
        <section
          aria-label="Key project metrics"
          className="grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          <Link href="/manager/reviews" className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl">
            <MetricCard
              label="Pending Reviews"
              value={metrics.pendingReviews}
              subtext="Awaiting your decision"
              tone="warning"
              icon={<Clock className="h-4 w-4" />}
              className="flex h-full flex-col justify-between border-slate-200/90"
            />
          </Link>
          <Link href="/manager/reviews" className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl">
            <MetricCard
              label="Flagged Checks"
              value={metrics.verificationFailures}
              subtext="Location or duplicate issues"
              tone="danger"
              icon={<ShieldAlert className="h-4 w-4" />}
              className="flex h-full flex-col justify-between border-slate-200/90"
            />
          </Link>
          <Link href="/manager/reviews" className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl">
            <MetricCard
              label="Similar Photos"
              value={metrics.similarityFlags}
              subtext="Look closely before approving"
              tone="warning"
              icon={<AlertTriangle className="h-4 w-4" />}
              className="flex h-full flex-col justify-between border-slate-200/90"
            />
          </Link>
          <Link href="/manager/projects" className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl">
            <MetricCard
              label="Approved"
              value={metrics.approvedEvidence}
              subtext={`${pluralize(metrics.activeProjects, "active project")} · ${pluralize(metrics.totalSites, "site")}`}
              tone="verified"
              icon={<CheckCircle2 className="h-4 w-4" />}
              className="flex h-full flex-col justify-between border-slate-200/90"
            />
          </Link>
        </section>

        {/* Project Completion + Upcoming Deadlines */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Project Completion
              </h2>
              <Link
                href="/manager/projects"
                className="text-xs font-semibold text-accent hover:underline"
              >
                Manage Projects
              </Link>
            </div>

            {projects.length === 0 ? (
              <EmptyState
                icon={<FolderPlus className="h-5 w-5" />}
                title="No projects yet"
                description="Create your first project to add sites, milestones, and team members."
                action={
                  <Button size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Create Project
                  </Button>
                }
                className="py-8"
              />
            ) : (
              <div className="space-y-4">
                {projects.slice(0, 5).map((project) => {
                  const pct =
                    project.totalMilestones > 0
                      ? Math.round(
                          (project.approvedMilestones / project.totalMilestones) *
                            100
                        )
                      : 0;
                  return (
                    <div key={project.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <Link
                          href={`/manager/projects/${project.id}`}
                          className="min-w-0 truncate text-sm font-semibold text-ink transition-colors hover:text-accent"
                        >
                          {project.name}
                        </Link>
                        <span className="telemetry shrink-0 text-xs font-medium text-ink-secondary">
                          {project.approvedMilestones}/{project.totalMilestones} ({pct}%)
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${project.name} completion`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="h-2 w-full overflow-hidden rounded-full bg-subtle"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            pct === 100 ? "bg-verified" : "bg-accent"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-xs text-ink-muted">
                        {project.code ? `${project.code} · ` : ""}
                        {pluralize(project.siteCount, "site")}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {projects.length > 0 && (
              <div className="flex items-center justify-between border-t border-slate-200/80 pt-3 text-xs text-ink-secondary">
                <span>
                  {pluralize(metrics.activeProjects, "active project")} ·{" "}
                  {pluralize(metrics.totalSites, "site")}
                </span>
                <Link
                  href="/manager/projects"
                  className="font-semibold text-accent hover:underline"
                >
                  View all &rarr;
                </Link>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Upcoming Deadlines
              </h2>
              <Link
                href="/manager/projects"
                className="text-xs font-semibold text-accent hover:underline"
              >
                All Milestones
              </Link>
            </div>

            {upcomingDeadlines.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No pending deadlines"
                description="Add milestones inside a project to track due dates and assign workers."
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-slate-200/80">
                {upcomingDeadlines.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/manager/projects/${m.projectId}`}
                        className="block truncate text-sm font-semibold text-ink transition-colors hover:text-accent"
                      >
                        {m.title}
                      </Link>
                      <p
                        title={`${m.projectName} · ${m.siteName}`}
                        className="truncate text-xs text-ink-muted"
                      >
                        {m.siteName}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <MilestoneStatusPill status={m.status} />
                      <span
                        suppressHydrationWarning
                        className="telemetry min-w-[46px] text-right text-xs text-ink-secondary"
                      >
                        {new Date(m.dueAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Evidence Queue with Separate Automated Check & Manager Review Filters */}
        <section className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Evidence Review Queue
                </h2>
                <Link
                  href="/manager/reviews"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Open Full Queue &rarr;
                </Link>
              </div>
              <p className="text-xs text-ink-secondary">
                Location and photo checks help review. Final decisions are
                recorded separately.
              </p>
            </div>

            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <div className="relative col-span-2 flex items-center sm:w-52">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search submissions..."
                  aria-label="Search evidence queue"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-surface pr-3 pl-8 text-xs text-ink placeholder:text-ink-muted transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
                />
              </div>
              <select
                value={verFilter}
                onChange={(e) => setVerFilter(e.target.value)}
                aria-label="Filter by automated check status"
                className="h-9 w-full min-w-0 truncate rounded-lg border border-slate-200 bg-surface px-2.5 text-xs text-ink transition-colors hover:border-slate-300 focus:border-accent focus:outline-none sm:w-auto sm:px-3"
              >
                <option value="all">All Check Results</option>
                <option value="passed">Passed</option>
                <option value="needs_review">Needs Review</option>
                <option value="failed">Failed</option>
              </select>
              <select
                value={revFilter}
                onChange={(e) => setRevFilter(e.target.value)}
                aria-label="Filter by manager review status"
                className="h-9 w-full min-w-0 truncate rounded-lg border border-slate-200 bg-surface px-2.5 text-xs text-ink transition-colors hover:border-slate-300 focus:border-accent focus:outline-none sm:w-auto sm:px-3"
              >
                <option value="all">All Review Statuses</option>
                <option value="submitted">Pending Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setVerFilter("all");
                    setRevFilter("all");
                  }}
                  className="col-span-2 h-9 justify-self-start rounded-lg px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-subtle cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {filteredQueue.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-5 w-5" />}
              title={
                queueItems.length === 0
                  ? "No submissions yet"
                  : "No matching submissions"
              }
              description={
                queueItems.length === 0
                  ? "Assign workers to project milestones so they can submit site photos."
                  : "Adjust your search or filters to view other submissions."
              }
              action={
                hasFilters ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setVerFilter("all");
                      setRevFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Link
                    href="/manager/projects"
                    className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
                  >
                    Open Projects &amp; Milestones
                  </Link>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-surface shadow-[var(--shadow-card)]">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="border-b border-slate-200/80 bg-canvas/80">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-ink-secondary">
                      Milestone &amp; Site
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-ink-secondary">
                      Worker
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-ink-secondary">
                      Automated Checks
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs font-semibold text-ink-secondary">
                      Manager Review
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {filteredQueue.map((item) => (
                    <tr
                      key={item.submissionId}
                      className="transition-colors hover:bg-canvas/70"
                    >
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/manager/reviews/${item.submissionId}`}
                          className="font-semibold text-accent hover:underline"
                        >
                          {item.milestoneTitle}
                        </Link>
                        <p className="text-xs text-ink-muted">{item.siteName}</p>
                      </td>
                      <td className="px-4 py-3.5 text-ink-secondary">
                        {item.workerName}
                      </td>
                      <td className="px-4 py-3.5">
                        <SystemVerificationPill
                          status={item.verificationStatus}
                          detail={item.verificationDetail}
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <MilestoneStatusPill status={item.reviewStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Status History */}
        <section className="rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)]">
          <h2 className="font-headline text-lg font-semibold text-ink">
            Recent Project Activity
          </h2>
          {recentActivity.length === 0 ? (
            <p className="mt-2 text-sm text-ink-secondary">
              Milestone updates will appear here once submissions and reviews
              begin.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200/80">
              {recentActivity.map((act) => (
                <li
                  key={act.id}
                  className="flex flex-col gap-1.5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <span className="flex flex-wrap items-center gap-1.5 text-ink">
                    <span className="font-semibold">{act.actorName}</span>
                    <span className="text-ink-secondary">updated</span>
                    <span className="font-semibold">{act.milestoneTitle}</span>
                    <span className="text-ink-secondary">to</span>
                    {isMilestoneStatus(act.newStatus) ? (
                      <MilestoneStatusPill status={act.newStatus} />
                    ) : (
                      <Badge tone="info">{act.newStatus}</Badge>
                    )}
                  </span>
                  <span
                    suppressHydrationWarning
                    className="telemetry shrink-0 text-xs text-ink-muted"
                  >
                    {new Date(act.createdAt).toLocaleString()}
                  </span>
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
