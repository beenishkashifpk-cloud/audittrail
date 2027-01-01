"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  FolderKanban,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { ClientShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  LocalDateTime,
  MetricCard,
  ProgressBar,
} from "@/components/ui";
import {
  formatClientPlural,
  formatClientProjectStatus,
} from "@/lib/domain/client-labels";
import { sanitizeUserFacingDescription } from "@/lib/domain/display-text";
import type { ClientPortalOverview } from "@/lib/domain/client-portal";

export interface ClientDashboardClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  initialOverview: ClientPortalOverview;
}

function projectStatusTone(status: string) {
  switch (status) {
    case "completed":
      return "verified" as const;
    case "archived":
      return "neutral" as const;
    default:
      return "info" as const;
  }
}

export function ClientDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  initialOverview,
}: ClientDashboardClientProps) {
  const [overview, setOverview] = React.useState(initialOverview);
  const [selectedProjectId, setSelectedProjectId] = React.useState<string>(
    initialOverview.selectedProjectId ?? ""
  );
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = React.useState<Record<string, boolean>>({});
  const [activeBottomTab, setActiveBottomTab] = React.useState<"timeline" | "updates">("timeline");

  async function handleSelectProject(nextProjectId: string) {
    setSelectedProjectId(nextProjectId);
    setLoading(true);
    setLoadError(null);
    try {
      const qs = nextProjectId
        ? `?projectId=${encodeURIComponent(nextProjectId)}`
        : "";
      const res = await fetch(`/api/client/overview${qs}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setLoadError(
          json?.message ?? "Could not refresh project progress right now."
        );
        return;
      }
      setOverview(json.data as ClientPortalOverview);
      setBrokenImageIds({});
    } catch {
      setLoadError(
        "Could not reach the server. Check your internet connection and try again."
      );
    } finally {
      setLoading(false);
    }
  }

  const isSingleProjectFocused =
    Boolean(selectedProjectId) || overview.projects.length === 1;
  const focusedProject = selectedProjectId
    ? overview.projects.find((p) => p.id === selectedProjectId) ?? null
    : overview.projects.length === 1
    ? overview.projects[0] ?? null
    : null;

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        {/* Top Header & Project Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
              Project Overview
            </h1>
          </div>

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            {overview.projects.length > 0 && (
              <select
                aria-label="Filter by project"
                value={selectedProjectId}
                onChange={(e) => void handleSelectProject(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink focus:border-accent sm:flex-none"
              >
                <option value="">My Projects</option>
                {overview.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.code ? ` (${p.code})` : ""}
                  </option>
                ))}
              </select>
            )}
            <Button
              size="sm"
              variant="secondary"
              loading={loading}
              onClick={() => void handleSelectProject(selectedProjectId)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </div>

        {loadError && <Alert tone="danger">{loadError}</Alert>}

        {overview.projects.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title="No projects shared with you yet"
            description="Once your Project Manager adds you to a project, approved progress and finished work photos will appear here."
          />
        ) : (
          <>
            {/* Hero Progress Card */}
            <section className="grid grid-cols-1 gap-6 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6 lg:grid-cols-12 lg:items-center">
              <div className="space-y-2.5 lg:col-span-8">
                <div className="flex flex-wrap items-center gap-2">
                  {isSingleProjectFocused && focusedProject && (
                    <Badge tone={projectStatusTone(focusedProject.status)}>
                      {formatClientProjectStatus(focusedProject.status)}
                    </Badge>
                  )}
                  <Badge tone="verified">
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    View only
                  </Badge>
                  {isSingleProjectFocused && focusedProject?.code && (
                    <span className="telemetry rounded-md bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary">
                      {focusedProject.code}
                    </span>
                  )}
                </div>
                <h2 className="font-headline text-2xl font-bold text-ink">
                  {isSingleProjectFocused && focusedProject
                    ? focusedProject.name
                    : `My Projects (${overview.aggregate.assignedProjects})`}
                </h2>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  <span className="telemetry font-semibold text-ink">
                    {overview.aggregate.completedMilestones} of{" "}
                    {overview.aggregate.totalMilestones}
                  </span>{" "}
                  tasks done. Counts approved work only.
                </p>
              </div>

              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-canvas p-5 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-secondary">
                    Overall Progress
                  </span>
                  <span className="telemetry font-headline text-2xl font-bold text-verified">
                    {overview.aggregate.overallProgressPercent}%
                  </span>
                </div>
                <ProgressBar
                  label="Overall approved progress"
                  value={overview.aggregate.overallProgressPercent}
                  showPercent={false}
                  tone="verified"
                />
                <p className="text-xs text-ink-muted">
                  {formatClientPlural(
                    overview.aggregate.approvedEvidenceCount,
                    "approved photo"
                  )}
                </p>
              </div>
            </section>

            {/* 4 KPI Summary Cards (aligned single-line labels) */}
            <section
              aria-label="Progress summary"
              className="grid grid-cols-2 gap-4 lg:grid-cols-4"
            >
              <MetricCard
                label="All tasks"
                value={overview.aggregate.totalMilestones}
                subtext={formatClientPlural(
                  overview.aggregate.assignedProjects,
                  "project"
                )}
                tone="default"
                icon={<FolderKanban className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-2 border-t-[#102A43]"
              />
              <MetricCard
                label="Done"
                value={overview.aggregate.completedMilestones}
                subtext="Approved"
                tone="verified"
                icon={<CheckCircle2 className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-2 border-t-[#0F766E]"
              />
              <MetricCard
                label="Left"
                value={overview.aggregate.pendingMilestones}
                subtext=""
                tone="warning"
                icon={<Clock className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-2 border-t-[#F4B740]"
              />
              <MetricCard
                label="Approved photos"
                value={overview.aggregate.approvedEvidenceCount}
                subtext="Ready to view"
                tone="verified"
                icon={<ImageIcon className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-2 border-t-[#0F766E]"
              />
            </section>

            {/* Your Projects */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Your Projects
                </h2>
                <Link
                  href="/client/evidence"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  View Approved Photos &rarr;
                </Link>
              </div>

              <div
                className={
                  overview.projects.length === 1
                    ? "grid max-w-2xl grid-cols-1 gap-4"
                    : "grid grid-cols-1 gap-4 md:grid-cols-2"
                }
              >
                {overview.projects.map((p) => {
                  const safeDescription = sanitizeUserFacingDescription(p.description);
                  return (
                  <article
                    key={p.id}
                    className="client-card flex flex-col justify-between gap-4 border-t-2 border-t-[#0F766E] p-5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-headline text-base font-semibold text-ink">
                            {p.name}
                          </h3>
                          {p.code && (
                            <p className="telemetry text-xs text-ink-muted">
                              {p.code}
                            </p>
                          )}
                        </div>
                        <Badge tone={projectStatusTone(p.status)}>
                          {formatClientProjectStatus(p.status)}
                        </Badge>
                      </div>

                      {safeDescription && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                          {safeDescription}
                        </p>
                      )}

                      <ProgressBar
                        label={`${p.progress.completedMilestones} of ${p.progress.totalMilestones} completed`}
                        value={p.progress.progressPercent}
                        tone="verified"
                      />

                      {p.sites.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {p.sites.map((s) => (
                            <span
                              key={s.id}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-canvas px-2 py-1 text-xs text-ink-secondary"
                            >
                              <MapPin className="h-3 w-3 text-accent" aria-hidden="true" />
                              <span>{s.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 text-xs text-ink-secondary">
                      <span className="telemetry">
                        {formatClientPlural(p.approvedEvidenceCount, "photo")} ·{" "}
                        {formatClientPlural(p.siteCount, "site")}
                        {p.penaltiesVisible
                          ? ` · ${formatClientPlural(p.recordedPenaltiesCount, "delay")}`
                          : ""}
                      </span>
                      <div className="flex items-center gap-3">
                        {p.nextMilestoneDueAt && (
                          <LocalDateTime
                            iso={p.nextMilestoneDueAt}
                            variant="date"
                            prefix="Due "
                            className="telemetry text-xs text-ink-muted"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSelectProject(p.id)}
                          className="font-semibold text-accent hover:underline cursor-pointer"
                        >
                          View Project
                        </button>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            </section>

            {/* Recent Approved Photos */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-lg font-semibold text-ink">
                    Recent Approved Photos
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    Approved photos only
                  </p>
                </div>
                <Link
                  href="/client/evidence"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                >
                  <span>View All Photos</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {overview.approvedEvidence.length === 0 ? (
                <EmptyState
                  icon={<ImageIcon className="h-5 w-5" />}
                  title="No approved photos yet"
                  description="Completed work photos appear here once your Project Manager reviews and approves them."
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {overview.approvedEvidence.slice(0, 6).map((item) => (
                    <Link
                      key={item.submissionId}
                      href={`/client/evidence/${item.submissionId}`}
                      className="client-card-interactive group flex flex-col overflow-hidden"
                    >
                      <div className="relative h-44 w-full overflow-hidden bg-canvas">
                        {item.signedImageUrl && !brokenImageIds[item.submissionId] ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.signedImageUrl}
                            alt={`Approved photo for ${item.milestoneTitle}`}
                            onError={() =>
                              setBrokenImageIds((prev) => ({
                                ...prev,
                                [item.submissionId]: true,
                              }))
                            }
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-ink-muted">
                            Tap to load photo
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                        <div>
                          <p className="text-xs font-semibold text-accent">
                            {item.projectName} · {item.siteName}
                          </p>
                          <h3 className="mt-0.5 text-sm font-semibold text-ink group-hover:text-accent">
                            {item.milestoneTitle}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between border-t border-slate-200/80 pt-2.5">
                          <Badge tone="verified">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </Badge>
                          <LocalDateTime
                            iso={item.approvedAt ?? item.receivedAt}
                            variant="date"
                            className="telemetry text-xs text-ink-muted"
                          />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Timeline & Recent Updates Tabs */}
            <section className="space-y-4">
              <div
                role="tablist"
                aria-label="Project schedule and updates"
                className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 pb-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeBottomTab === "timeline"}
                  onClick={() => setActiveBottomTab("timeline")}
                  className={`inline-flex min-h-[40px] items-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                    activeBottomTab === "timeline"
                      ? "bg-[#102A43] text-white"
                      : "bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
                  }`}
                >
                  Timeline ({overview.milestones.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeBottomTab === "updates"}
                  onClick={() => setActiveBottomTab("updates")}
                  className={`inline-flex min-h-[40px] items-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                    activeBottomTab === "updates"
                      ? "bg-[#102A43] text-white"
                      : "bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
                  }`}
                >
                  Recent Updates ({overview.recentActivity.length})
                </button>
              </div>

              {activeBottomTab === "timeline" ? (
                overview.milestones.length === 0 ? (
                  <EmptyState
                    icon={<CalendarClock className="h-5 w-5" />}
                    title="No tasks scheduled yet"
                    description="Tasks added by your manager will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-surface shadow-[var(--shadow-card)]">
                    <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                      <thead className="border-b border-slate-200/80 bg-canvas/80">
                        <tr>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Task
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Project &amp; Site
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Due date
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80">
                        {overview.milestones.map((m) => (
                          <tr key={m.id} className="hover:bg-canvas/70">
                            <td className="px-4 py-3">
                              {m.approvedSubmissionId ? (
                                <Link
                                  href={`/client/evidence/${m.approvedSubmissionId}`}
                                  className="font-semibold text-accent hover:underline"
                                >
                                  {m.title}
                                </Link>
                              ) : (
                                <span className="font-semibold text-ink">
                                  {m.title}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-ink-secondary">
                              {m.projectName} · {m.siteName}
                            </td>
                            <td className="telemetry whitespace-nowrap px-4 py-3 text-ink-muted">
                              <LocalDateTime iso={m.dueAt} variant="date" />
                            </td>
                            <td className="px-4 py-3">
                              {m.status === "approved" ? (
                                <Badge tone="verified">
                                  <CheckCircle2
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  Approved
                                </Badge>
                              ) : (
                                <Badge tone="warning">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  In progress
                                </Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <div className="rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)]">
                  {overview.recentActivity.length === 0 ? (
                    <p className="text-sm leading-relaxed text-ink-secondary">
                      Updates appear here once your manager approves finished work.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-200/80">
                      {overview.recentActivity.map((act) => (
                        <li key={act.id} className="py-3 first:pt-0 last:pb-0">
                          <Link
                            href={`/client/evidence/${act.submissionId}`}
                            className="group block"
                          >
                            <p className="text-sm font-semibold text-ink group-hover:text-accent">
                              {act.milestoneTitle}
                            </p>
                            <p className="text-xs text-ink-secondary">
                              {act.projectName} · {act.siteName}
                            </p>
                            <p className="telemetry mt-0.5 text-xs text-verified">
                              <LocalDateTime
                                iso={act.approvedAt}
                                variant="dateTime"
                                prefix="Approved "
                              />
                            </p>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </ClientShell>
  );
}
