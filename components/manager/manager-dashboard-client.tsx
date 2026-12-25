"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderPlus,
  Inbox,
  Plus,
  ShieldAlert,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Badge,
  Button,
  EmptyState,
  MetricCard,
  MilestoneStatusPill,
  ProgressBar,
  SystemVerificationPill,
} from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";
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
}: ManagerDashboardClientProps) {
  const [createOpen, setCreateOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [verFilter, setVerFilter] = React.useState<string>("all");
  const [revFilter, setRevFilter] = React.useState<string>("all");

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
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Project</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Stitch v2 KPI Row */}
        <section
          aria-label="Key verification metrics"
          className="grid grid-cols-2 gap-4 md:grid-cols-4"
        >
          <MetricCard
            label="Pending Reviews"
            value={metrics.pendingReviews}
            subtext="Awaiting manager decision"
            tone="warning"
            icon={<Clock className="h-4 w-4" />}
          />
          <MetricCard
            label="Check Failures"
            value={metrics.verificationFailures}
            subtext="Outside site boundary or exact duplicate"
            tone="danger"
            icon={<ShieldAlert className="h-4 w-4" />}
          />
          <MetricCard
            label="Similar Photo Alerts"
            value={metrics.similarityFlags}
            subtext="Flagged for manager review"
            tone="warning"
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <MetricCard
            label="Approved Evidence"
            value={metrics.approvedEvidence}
            subtext={`${metrics.activeProjects} active projects · ${metrics.totalSites} sites`}
            tone="verified"
            icon={<CheckCircle2 className="h-4 w-4" />}
          />
        </section>

        {/* Project Completion + Upcoming Deadlines */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-6">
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
                description="Next step: create your first project, add site boundary coordinates and milestones, and invite field workers."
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
                    <div key={project.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/manager/projects/${project.id}`}
                          className="truncate text-sm font-semibold text-ink hover:text-accent"
                        >
                          {project.name}
                        </Link>
                        <span className="telemetry shrink-0 text-xs text-ink-secondary">
                          {project.approvedMilestones}/{project.totalMilestones} ({pct}%)
                        </span>
                      </div>
                      <ProgressBar
                        label={`${project.name} completion`}
                        value={pct}
                        showPercent={false}
                        tone={pct === 100 ? "verified" : "accent"}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {projects.length > 0 && (
              <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-ink-secondary">
                <span>
                  {metrics.activeProjects} active project(s) · {metrics.totalSites} configured site(s)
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

          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-6">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Upcoming Milestone Deadlines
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
                description="Add milestones inside a project to track due dates and assign field workers."
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-border">
                {upcomingDeadlines.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/manager/projects/${m.projectId}`}
                        className="block truncate text-sm font-semibold text-ink hover:text-accent"
                      >
                        {m.title}
                      </Link>
                      <p className="truncate text-xs text-ink-secondary">
                        {m.projectName} · {m.siteName}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <MilestoneStatusPill status={m.status} />
                      <span
                        suppressHydrationWarning
                        className="telemetry text-xs text-ink-secondary"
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

        {/* Evidence Queue with Separate System Verification & Manager Review Filters */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-3">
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
                Automated location and photo checks appear separately from
                Manager review decisions.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search milestone, site, or worker..."
                aria-label="Search evidence queue"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent"
              />
              <select
                value={verFilter}
                onChange={(e) => setVerFilter(e.target.value)}
                aria-label="Filter by automated check status"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent"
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
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-ink focus:border-accent"
              >
                <option value="all">All Review Statuses</option>
                <option value="submitted">Pending Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {filteredQueue.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-5 w-5" />}
              title="No matching evidence submissions"
              description={
                queueItems.length === 0
                  ? "No worker photo submissions have been received yet. Assign workers to project milestones so they can submit site evidence."
                  : "Adjust your search or status filters to see other submissions."
              }
              action={
                <Link
                  href="/manager/projects"
                  className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  Open Projects &amp; Milestones
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-[var(--shadow-card)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-border bg-canvas">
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
                <tbody className="divide-y divide-border">
                  {filteredQueue.map((item) => (
                    <tr key={item.submissionId} className="hover:bg-canvas/70">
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
        <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
          <h2 className="font-headline text-lg font-semibold text-ink">
            Recent Audit Activity
          </h2>
          {recentActivity.length === 0 ? (
            <p className="mt-2 text-sm text-ink-secondary">
              Milestone status transitions will appear here once workers submit
              evidence and managers record decisions.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {recentActivity.map((act) => (
                <li
                  key={act.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                >
                  <span className="text-ink">
                    <span className="font-semibold">{act.actorName}</span> moved{" "}
                    <span className="font-semibold">{act.milestoneTitle}</span>{" "}
                    to <Badge tone="info">{act.newStatus}</Badge>
                  </span>
                  <span
                    suppressHydrationWarning
                    className="telemetry text-xs text-ink-muted"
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
