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
  MetricCard,
  ProgressBar,
} from "@/components/ui";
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
          json?.message ?? "Unable to refresh project progress right now."
        );
        return;
      }
      setOverview(json.data as ClientPortalOverview);
    } catch {
      setLoadError(
        "Network error while loading project progress. Please retry."
      );
    } finally {
      setLoading(false);
    }
  }

  const focusedProject = selectedProjectId
    ? overview.projects.find((p) => p.id === selectedProjectId) ?? null
    : overview.projects[0] ?? null;

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        {/* Top Filter & Read-Only Scope Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
              Client Progress Portal
            </h1>
            <p className="text-xs text-ink-secondary">
              Shows only manager-approved milestone completion and verified
              project photos for your authorized projects.
            </p>
          </div>

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            {overview.projects.length > 0 && (
              <select
                aria-label="Filter by assigned project"
                value={selectedProjectId}
                onChange={(e) => void handleSelectProject(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink focus:border-accent sm:flex-none"
              >
                <option value="">All Authorized Projects</option>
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

        {/* Empty State if Client has zero assigned projects */}
        {overview.projects.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title="No assigned client projects yet"
            description="Once a Project Manager adds your account as a Client member on a project, verified milestone progress and approved evidence will appear here automatically."
          />
        ) : (
          <>
            {/* Hero Completion Banner (Stitch v2 Client Portal) */}
            {focusedProject && (
              <section className="grid grid-cols-1 gap-6 rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] lg:grid-cols-12 lg:items-center">
                <div className="space-y-2.5 lg:col-span-8">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={projectStatusTone(focusedProject.status)}>
                      Status: {focusedProject.status}
                    </Badge>
                    <Badge tone="verified">
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      Approved Evidence Only
                    </Badge>
                    {focusedProject.code && (
                      <span className="telemetry text-xs font-semibold text-ink-muted">
                        {focusedProject.code}
                      </span>
                    )}
                  </div>
                  <h2 className="font-headline text-2xl font-bold text-ink">
                    {selectedProjectId
                      ? focusedProject.name
                      : `Portfolio Summary (${overview.aggregate.assignedProjects} Authorized Project${
                          overview.aggregate.assignedProjects === 1 ? "" : "s"
                        })`}
                  </h2>
                  <p className="text-sm text-ink-secondary">
                    <span className="telemetry font-semibold text-ink">
                      {overview.aggregate.completedMilestones} of{" "}
                      {overview.aggregate.totalMilestones}
                    </span>{" "}
                    milestones manager-approved for client visibility. Pending or
                    rejected submissions remain internal and never inflate
                    completion.
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-canvas p-5 space-y-2.5 lg:col-span-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink-secondary">
                      Approved Completion
                    </span>
                    <span className="telemetry font-headline text-2xl font-bold text-verified">
                      {overview.aggregate.overallProgressPercent}%
                    </span>
                  </div>
                  <ProgressBar
                    label="Approved milestone completion"
                    value={overview.aggregate.overallProgressPercent}
                    showPercent={false}
                    tone="verified"
                  />
                  <p className="telemetry text-[11px] text-ink-muted">
                    {overview.aggregate.approvedEvidenceCount} approved photo
                    record(s)
                  </p>
                </div>
              </section>
            )}

            {/* 4 Client KPI Summary Cards */}
            <section
              aria-label="Client progress summary metrics"
              className="grid grid-cols-2 gap-4 md:grid-cols-4"
            >
              <MetricCard
                label="Total Milestones"
                value={overview.aggregate.totalMilestones}
                subtext={`${overview.aggregate.assignedProjects} project(s) in scope`}
                tone="default"
                icon={<FolderKanban className="h-4 w-4" />}
              />
              <MetricCard
                label="Completed (Approved)"
                value={overview.aggregate.completedMilestones}
                subtext="Verified by project manager"
                tone="verified"
                icon={<CheckCircle2 className="h-4 w-4" />}
              />
              <MetricCard
                label="Pending Milestones"
                value={overview.aggregate.pendingMilestones}
                subtext="Awaiting field work or sign-off"
                tone="warning"
                icon={<Clock className="h-4 w-4" />}
              />
              <MetricCard
                label="Approved Evidence"
                value={overview.aggregate.approvedEvidenceCount}
                subtext="Signed private gallery items"
                tone="verified"
                icon={<ImageIcon className="h-4 w-4" />}
              />
            </section>

            {/* Assigned Projects & Sites Breakdown */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Authorized Projects &amp; Sites
                </h2>
                <Link
                  href="/client/evidence"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Open Approved Gallery &rarr;
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {overview.projects.map((p) => (
                  <article
                    key={p.id}
                    className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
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
                          {p.status}
                        </Badge>
                      </div>

                      {p.description && (
                        <p className="text-xs text-ink-secondary line-clamp-2">
                          {p.description}
                        </p>
                      )}

                      <ProgressBar
                        label={`${p.progress.completedMilestones}/${p.progress.totalMilestones} milestones approved`}
                        value={p.progress.progressPercent}
                        tone="verified"
                      />

                      {p.sites.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {p.sites.map((s) => (
                            <span
                              key={s.id}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-1 text-[11px] text-ink-secondary"
                            >
                              <MapPin className="h-3 w-3 text-accent" aria-hidden="true" />
                              <span>{s.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-ink-secondary">
                      <span className="telemetry">
                        {p.approvedEvidenceCount} approved photo(s) · {p.siteCount} site(s)
                        {p.penaltiesVisible
                          ? ` · ${p.recordedPenaltiesCount} penalty assessment(s)`
                          : ""}
                      </span>
                      <div className="flex items-center gap-3">
                        {p.nextMilestoneDueAt && (
                          <span className="telemetry text-[11px] text-ink-muted">
                            Next due:{" "}
                            <span suppressHydrationWarning>
                              {new Date(p.nextMilestoneDueAt).toLocaleDateString()}
                            </span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSelectProject(p.id)}
                          className="font-semibold text-accent hover:underline cursor-pointer"
                        >
                          Focus View
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Recent Approved Evidence Gallery Strip */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-lg font-semibold text-ink">
                    Recent Approved Evidence
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    Displays only manager-approved milestone photos through
                    protected viewing links.
                  </p>
                </div>
                <Link
                  href="/client/evidence"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                >
                  <span>View Full Gallery</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {overview.approvedEvidence.length === 0 ? (
                <EmptyState
                  icon={<ImageIcon className="h-5 w-5" />}
                  title="No manager-approved evidence yet"
                  description="Photos appear here only after a Project Manager reviews and approves a milestone submission."
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {overview.approvedEvidence.slice(0, 6).map((item) => (
                    <Link
                      key={item.submissionId}
                      href={`/client/evidence/${item.submissionId}`}
                      className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow-card)] transition-colors hover:border-accent"
                    >
                      <div className="relative h-44 w-full bg-canvas overflow-hidden">
                        {item.signedImageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.signedImageUrl}
                            alt={`Approved evidence for ${item.milestoneTitle}`}
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                            Signed preview expired — open to refresh
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                        <div>
                          <p className="text-[11px] font-semibold text-accent">
                            {item.projectName} · {item.siteName}
                          </p>
                          <h3 className="mt-0.5 text-sm font-semibold text-ink group-hover:text-accent">
                            {item.milestoneTitle}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between border-t border-border pt-2.5">
                          <Badge tone="verified">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </Badge>
                          <span
                            suppressHydrationWarning
                            className="telemetry text-[11px] text-ink-muted"
                          >
                            {new Date(
                              item.approvedAt ?? item.receivedAt
                            ).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Authorized Milestone Timeline & Latest Activity */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              <div className="space-y-3 lg:col-span-8">
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Authorized Milestone Timeline
                </h2>

                {overview.milestones.length === 0 ? (
                  <EmptyState
                    icon={<CalendarClock className="h-5 w-5" />}
                    title="No milestones scheduled yet"
                    description="Milestones configured by your Project Manager will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-[var(--shadow-card)]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="border-b border-border bg-canvas">
                        <tr>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Milestone
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Project &amp; Site
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Target Date
                          </th>
                          <th className="px-4 py-3 font-semibold text-ink-secondary">
                            Client Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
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
                            <td
                              suppressHydrationWarning
                              className="px-4 py-3 telemetry text-ink-muted"
                            >
                              {new Date(m.dueAt).toLocaleDateString()}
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
                                  Pending Approval
                                </Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-3 lg:col-span-4">
                <h2 className="font-headline text-base font-semibold text-ink">
                  Latest Approved Activity
                </h2>
                {overview.recentActivity.length === 0 ? (
                  <p className="text-xs text-ink-secondary">
                    Approved milestones appear here as soon as manager sign-off
                    occurs.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {overview.recentActivity.map((act) => (
                      <li key={act.id} className="py-2.5 first:pt-0 last:pb-0">
                        <Link
                          href={`/client/evidence/${act.submissionId}`}
                          className="block group"
                        >
                          <p className="text-xs font-semibold text-ink group-hover:text-accent">
                            {act.milestoneTitle}
                          </p>
                          <p className="text-[11px] text-ink-secondary">
                            {act.projectName} · {act.siteName}
                          </p>
                          <p className="telemetry mt-0.5 text-[11px] text-verified">
                            Approved{" "}
                            <span suppressHydrationWarning>
                              {new Date(act.approvedAt).toLocaleString()}
                            </span>
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </ClientShell>
  );
}
