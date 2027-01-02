"use client";

import * as React from "react";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  FolderKanban,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  ClientAiHub,
  type ClientAiTab,
} from "@/components/client/client-ai-hub";
import { ClientMilestoneAiCard } from "@/components/client/client-milestone-ai-panel";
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
import type { ClientMilestoneUpdateResponse } from "@/lib/domain/client-ai";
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
  aiEnabled?: boolean;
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

function ProjectStatusIcon({ status }: { status: string }) {
  if (status === "completed") {
    return <CheckCircle2 className="h-3 w-3" aria-hidden="true" />;
  }
  if (status === "archived") {
    return <Archive className="h-3 w-3" aria-hidden="true" />;
  }
  return <Clock className="h-3 w-3" aria-hidden="true" />;
}

export function ClientDashboardClient({
  userName,
  userEmail,
  authorizedRoles,
  initialOverview,
  aiEnabled = false,
}: ClientDashboardClientProps) {
  const [overview, setOverview] = React.useState(initialOverview);
  const [selectedProjectId, setSelectedProjectId] = React.useState<string>(
    initialOverview.selectedProjectId ?? ""
  );
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = React.useState<Record<string, boolean>>({});
  const [activeBottomTab, setActiveBottomTab] = React.useState<"timeline" | "updates">("timeline");

  // Client AI state (Features A–D)
  const [aiTab, setAiTab] = React.useState<ClientAiTab>("summary");
  const aiPromptSeqRef = React.useRef(0);
  const [externalAssistantPrompt, setExternalAssistantPrompt] = React.useState<{
    seq: number;
    text: string;
  } | null>(null);
  const [expandedMilestoneAiId, setExpandedMilestoneAiId] = React.useState<
    string | null
  >(null);
  const [milestoneAiCache, setMilestoneAiCache] = React.useState<
    Record<string, ClientMilestoneUpdateResponse>
  >({});
  const [milestoneAiLoadingId, setMilestoneAiLoadingId] = React.useState<
    string | null
  >(null);
  const [milestoneAiErrors, setMilestoneAiErrors] = React.useState<
    Record<string, string | null>
  >({});

  async function loadMilestoneAiUpdate(
    milestoneId: string,
    forceRegenerate = false
  ) {
    setExpandedMilestoneAiId(milestoneId);
    if (!forceRegenerate && milestoneAiCache[milestoneId]) {
      return;
    }
    setMilestoneAiLoadingId(milestoneId);
    setMilestoneAiErrors((prev) => ({ ...prev, [milestoneId]: null }));
    try {
      const res = await fetch("/api/ai/client/milestone-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ milestoneId, forceRegenerate }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setMilestoneAiErrors((prev) => ({
          ...prev,
          [milestoneId]:
            typeof json?.message === "string"
              ? json.message
              : "Could not load milestone explanation right now.",
        }));
        return;
      }
      setMilestoneAiCache((prev) => ({
        ...prev,
        [milestoneId]: json.data as ClientMilestoneUpdateResponse,
      }));
    } catch {
      setMilestoneAiErrors((prev) => ({
        ...prev,
        [milestoneId]: "Could not reach the server. Please try again.",
      }));
    } finally {
      setMilestoneAiLoadingId((prev) => (prev === milestoneId ? null : prev));
    }
  }

  function handleAskAssistantFromMilestone(question: string) {
    aiPromptSeqRef.current += 1;
    setExternalAssistantPrompt({
      seq: aiPromptSeqRef.current,
      text: question,
    });
    setAiTab("assistant");
    if (typeof document !== "undefined") {
      document
        .getElementById("client-ai-insights")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  async function handleSelectProject(nextProjectId: string) {
    setSelectedProjectId(nextProjectId);
    setLoading(true);
    setLoadError(null);
    if (typeof window !== "undefined") {
      const nextUrl = nextProjectId
        ? `/client?projectId=${encodeURIComponent(nextProjectId)}`
        : "/client";
      window.history.replaceState(null, "", nextUrl);
    }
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
  const focusedDescription = focusedProject
    ? sanitizeUserFacingDescription(focusedProject.description)
    : null;
  const nextUpcomingStage = overview.milestones.find((m) => m.status !== "approved") ?? null;
  const evidencePageHref = selectedProjectId
    ? `/client/evidence?projectId=${encodeURIComponent(selectedProjectId)}`
    : "/client/evidence";

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        {/* Top Header & Project Switcher */}
        <div className="client-no-print flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-headline text-2xl font-bold tracking-tight text-[#102A43]">
              Project Overview
            </h1>
            <p className="text-sm text-[#52677D]">
              Track verified project progress, upcoming stages, and approved site photos.
            </p>
          </div>

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            {overview.projects.length > 0 && (
              <select
                aria-label="Filter by project"
                value={selectedProjectId}
                onChange={(e) => void handleSelectProject(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink focus:border-accent sm:flex-none min-h-[40px] sm:min-w-[210px]"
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
              className="min-h-[40px] shrink-0"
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
            <section className="client-no-print client-card grid grid-cols-1 gap-6 border-t-[3px] border-t-[#102A43] p-5 sm:p-6 lg:grid-cols-12 lg:items-center">
              <div className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-2">
                  {isSingleProjectFocused && focusedProject && (
                    <Badge tone={projectStatusTone(focusedProject.status)}>
                      <ProjectStatusIcon status={focusedProject.status} />
                      {formatClientProjectStatus(focusedProject.status)}
                    </Badge>
                  )}
                  <Badge tone="verified">
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    View only
                  </Badge>
                  {isSingleProjectFocused && focusedProject?.code && (
                    <span className="telemetry rounded-md border border-[#D9E2EC] bg-[#EDF2F7] px-2.5 py-0.5 text-xs font-semibold text-[#334E68]">
                      {focusedProject.code}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-headline text-2xl font-bold tracking-tight text-[#102A43]">
                    {isSingleProjectFocused && focusedProject
                      ? focusedProject.name
                      : `My Projects (${overview.aggregate.assignedProjects})`}
                  </h2>
                  {isSingleProjectFocused && focusedDescription ? (
                    <p className="mt-1.5 text-sm leading-relaxed text-[#334E68]">
                      {focusedDescription}
                    </p>
                  ) : !isSingleProjectFocused ? (
                    <p className="mt-1.5 text-sm leading-relaxed text-[#52677D]">
                      Combined progress across all projects shared with your account.
                    </p>
                  ) : null}
                </div>

                <p className="text-sm leading-relaxed text-[#334E68]">
                  <span className="telemetry font-semibold text-[#102A43]">
                    {overview.aggregate.completedMilestones} of{" "}
                    {overview.aggregate.totalMilestones}
                  </span>{" "}
                  stages approved by your Project Manager.
                  {isSingleProjectFocused && nextUpcomingStage && (
                    <>
                      {" "}
                      Next stage due{" "}
                      <LocalDateTime
                        iso={nextUpcomingStage.dueAt}
                        variant="date"
                        className="telemetry font-semibold text-[#102A43]"
                      />
                      .
                    </>
                  )}
                </p>
              </div>

              <div className="space-y-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-5 lg:col-span-5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                    Overall Progress
                  </span>
                  <span className="telemetry font-headline text-3xl font-bold text-[#0F766E]">
                    {overview.aggregate.overallProgressPercent}%
                  </span>
                </div>
                <ProgressBar
                  label="Overall approved progress"
                  value={overview.aggregate.overallProgressPercent}
                  showPercent={false}
                  tone="verified"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#52677D]">
                  <span>
                    {formatClientPlural(
                      overview.aggregate.approvedEvidenceCount,
                      "approved photo"
                    )}
                  </span>
                  {focusedProject && focusedProject.siteCount > 0 && (
                    <span>{formatClientPlural(focusedProject.siteCount, "site")}</span>
                  )}
                </div>
              </div>
            </section>

            {/* 3 Genuine Project Metrics */}
            <section
              aria-label="Progress summary"
              className="client-no-print grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <MetricCard
                label="Completed Stages"
                value={overview.aggregate.completedMilestones}
                subtext={`of ${overview.aggregate.totalMilestones} total stages`}
                tone="verified"
                icon={<CheckCircle2 className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-[3px] border-t-[#0F766E]"
              />
              <MetricCard
                label="Upcoming Stages"
                value={overview.aggregate.pendingMilestones}
                subtext={
                  overview.aggregate.pendingMilestones > 0
                    ? "Remaining in project schedule"
                    : "All scheduled stages approved"
                }
                tone="warning"
                icon={<Clock className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-[3px] border-t-[#F4B740]"
              />
              <MetricCard
                label="Approved Photos"
                value={overview.aggregate.approvedEvidenceCount}
                subtext={
                  overview.aggregate.approvedEvidenceCount > 0
                    ? "Verified & ready to view"
                    : "Photos appear after manager approval"
                }
                tone="default"
                icon={<ImageIcon className="h-4 w-4" />}
                className="flex flex-col justify-between border-t-[3px] border-t-[#102A43]"
              />
            </section>

            {/* Client Project AI Insights (Summary, Assistant, Weekly Report) */}
            {aiEnabled && (
              <ClientAiHub
                overview={overview}
                selectedProjectId={selectedProjectId}
                activeTab={aiTab}
                onTabChange={setAiTab}
                externalAssistantPrompt={externalAssistantPrompt}
              />
            )}

            {/* Your Projects */}
            <section className="client-no-print space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-bold text-[#102A43]">
                  {overview.projects.length === 1 ? "Project Sites & Details" : "Your Projects"}
                </h2>
                <Link
                  href={evidencePageHref}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap"
                >
                  <span>View Approved Photos</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div
                className={
                  overview.projects.length === 1
                    ? "grid grid-cols-1 gap-4"
                    : "grid grid-cols-1 gap-4 md:grid-cols-2"
                }
              >
                {overview.projects.map((p) => {
                  const safeDescription = sanitizeUserFacingDescription(p.description);
                  const isFocusedCard = selectedProjectId === p.id;
                  return (
                    <article
                      key={p.id}
                      className={`client-card flex flex-col justify-between gap-4 border-t-[3px] p-5 transition-shadow ${
                        isFocusedCard
                          ? "border-t-[#102A43] ring-1 ring-[#102A43]/15"
                          : "border-t-[#0F766E]"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-headline text-base font-bold text-[#102A43]">
                              {p.name}
                            </h3>
                            {p.code && (
                              <p className="telemetry mt-0.5 text-xs font-medium text-[#52677D]">
                                {p.code}
                              </p>
                            )}
                          </div>
                          <Badge tone={projectStatusTone(p.status)}>
                            <ProjectStatusIcon status={p.status} />
                            {formatClientProjectStatus(p.status)}
                          </Badge>
                        </div>

                        {safeDescription && (
                          <p className="line-clamp-2 text-sm leading-relaxed text-[#334E68]">
                            {safeDescription}
                          </p>
                        )}

                        {overview.projects.length > 1 && (
                          <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs">
                            <span className="font-medium text-[#334E68]">
                              {p.progress.completedMilestones} of {p.progress.totalMilestones} stages approved
                            </span>
                            <span className="telemetry font-bold text-[#0F766E]">
                              {p.progress.progressPercent}%
                            </span>
                          </div>
                        )}

                        {p.sites.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {p.sites.map((s) => (
                              <span
                                key={s.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E2EC] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#334E68]"
                              >
                                <MapPin className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                                <span>{s.name}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D9E2EC] pt-3 text-xs text-[#52677D]">
                        <span className="telemetry font-medium">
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
                              className="telemetry text-xs text-[#52677D]"
                            />
                          )}
                          {overview.projects.length > 1 ? (
                            <button
                              type="button"
                              onClick={() =>
                                void handleSelectProject(isFocusedCard ? "" : p.id)
                              }
                              className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                            >
                              {isFocusedCard ? "Show All" : "View Project"}
                            </button>
                          ) : (
                            <Link
                              href={`/client/evidence?projectId=${encodeURIComponent(p.id)}`}
                              className="font-semibold text-[#0F766E] hover:underline"
                            >
                              Browse Photos
                            </Link>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* Recent Approved Photos */}
            <section className="client-no-print space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline text-lg font-bold text-[#102A43]">
                    Recent Approved Photos
                  </h2>
                  <p className="text-sm text-[#52677D]">
                    Verified work photos approved by your Project Manager.
                  </p>
                </div>
                <Link
                  href={evidencePageHref}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap"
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
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EDF2F7]">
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
                          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-[#52677D]">
                            <ImageIcon className="h-5 w-5 text-[#52677D]" aria-hidden="true" />
                            <span>Tap to view photo</span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between gap-2.5 p-4">
                        <div>
                          <p className="text-xs font-semibold text-[#0F766E]">
                            {item.projectName} · {item.siteName}
                          </p>
                          <h3 className="mt-1 text-sm font-bold text-[#102A43] group-hover:text-[#0F766E]">
                            {item.milestoneTitle}
                          </h3>
                        </div>
                        <div className="flex items-center justify-between border-t border-[#D9E2EC] pt-2.5">
                          <Badge tone="verified">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </Badge>
                          <LocalDateTime
                            iso={item.approvedAt ?? item.receivedAt}
                            variant="date"
                            className="telemetry text-xs text-[#52677D]"
                          />
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Timeline & Recent Updates Tabs */}
            <section className="client-no-print space-y-4">
              <div
                role="tablist"
                aria-label="Project schedule and updates"
                className="flex flex-wrap items-center gap-2 border-b border-[#D9E2EC] pb-2.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeBottomTab === "timeline"}
                  onClick={() => setActiveBottomTab("timeline")}
                  className={`inline-flex min-h-[40px] items-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                    activeBottomTab === "timeline"
                      ? "bg-[#102A43] text-white shadow-xs"
                      : "bg-white text-[#334E68] border border-[#D9E2EC] hover:bg-[#EDF2F7] hover:text-[#102A43]"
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
                      ? "bg-[#102A43] text-white shadow-xs"
                      : "bg-white text-[#334E68] border border-[#D9E2EC] hover:bg-[#EDF2F7] hover:text-[#102A43]"
                  }`}
                >
                  Recent Updates ({overview.recentActivity.length})
                </button>
              </div>

              {activeBottomTab === "timeline" ? (
                overview.milestones.length === 0 ? (
                  <EmptyState
                    icon={<CalendarClock className="h-5 w-5" />}
                    title="No stages scheduled yet"
                    description="Stages added by your Project Manager will appear here."
                  />
                ) : (
                  <>
                    {/* Mobile stacked cards — prevents horizontal scrollbars on narrow viewports */}
                    <div className="space-y-3 md:hidden">
                      {overview.milestones.map((m) => {
                        const isExpanded = expandedMilestoneAiId === m.id;
                        return (
                          <div
                            key={m.id}
                            className="client-card flex flex-col gap-2.5 p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                {m.approvedSubmissionId ? (
                                  <Link
                                    href={`/client/evidence/${m.approvedSubmissionId}`}
                                    className="text-sm font-bold text-[#0F766E] hover:underline"
                                  >
                                    {m.title}
                                  </Link>
                                ) : (
                                  <p className="text-sm font-bold text-[#102A43]">
                                    {m.title}
                                  </p>
                                )}
                                <p className="mt-0.5 text-xs text-[#52677D]">
                                  {m.projectName} · {m.siteName}
                                </p>
                              </div>
                              {m.status === "approved" ? (
                                <Badge tone="verified">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  Approved
                                </Badge>
                              ) : (
                                <Badge tone="warning">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  In progress
                                </Badge>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D9E2EC] pt-2 text-xs text-[#52677D]">
                              <span>
                                Due{" "}
                                <LocalDateTime
                                  iso={m.dueAt}
                                  variant="date"
                                  className="telemetry font-medium text-[#334E68]"
                                />
                              </span>
                              <div className="flex flex-wrap items-center gap-3">
                                {aiEnabled && (
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    onClick={() =>
                                      isExpanded
                                        ? setExpandedMilestoneAiId(null)
                                        : void loadMilestoneAiUpdate(m.id)
                                    }
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#102A43] hover:border-[#0F766E] cursor-pointer"
                                  >
                                    <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                                    {isExpanded ? "Hide AI Update" : "AI Update"}
                                  </button>
                                )}
                                {m.approvedSubmissionId && (
                                  <Link
                                    href={`/client/evidence/${m.approvedSubmissionId}`}
                                    className="font-semibold text-[#0F766E] hover:underline"
                                  >
                                    View photo &rarr;
                                  </Link>
                                )}
                              </div>
                            </div>

                            {aiEnabled && isExpanded && (
                              <div className="pt-1">
                                <ClientMilestoneAiCard
                                  milestoneTitle={m.title}
                                  loading={milestoneAiLoadingId === m.id}
                                  errorMsg={milestoneAiErrors[m.id] ?? null}
                                  data={milestoneAiCache[m.id] ?? null}
                                  onRetry={() => void loadMilestoneAiUpdate(m.id, true)}
                                  onRefresh={() => void loadMilestoneAiUpdate(m.id, true)}
                                  onAskAssistant={handleAskAssistantFromMilestone}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop clean table */}
                    <div className="hidden overflow-x-auto rounded-xl border border-[#D9E2EC] bg-white shadow-[var(--shadow-card)] md:block">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead className="border-b border-[#D9E2EC] bg-[#F8FAFC]">
                          <tr>
                            <th className="px-4 py-3 text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                              Work Stage
                            </th>
                            <th className="px-4 py-3 text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                              Project &amp; Site
                            </th>
                            <th className="px-4 py-3 text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                              Due Date
                            </th>
                            <th className="px-4 py-3 text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                              Status
                            </th>
                            {aiEnabled && (
                              <th className="px-4 py-3 text-right text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                                Milestone Update
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#D9E2EC]">
                          {overview.milestones.map((m) => {
                            const isExpanded = expandedMilestoneAiId === m.id;
                            return (
                              <React.Fragment key={m.id}>
                                <tr className="hover:bg-[#F8FAFC]">
                                  <td className="px-4 py-3.5">
                                    {m.approvedSubmissionId ? (
                                      <Link
                                        href={`/client/evidence/${m.approvedSubmissionId}`}
                                        className="font-semibold text-[#0F766E] hover:underline"
                                      >
                                        {m.title}
                                      </Link>
                                    ) : (
                                      <span className="font-semibold text-[#102A43]">
                                        {m.title}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3.5 text-[#334E68]">
                                    {m.projectName} · {m.siteName}
                                  </td>
                                  <td className="telemetry whitespace-nowrap px-4 py-3.5 text-[#52677D]">
                                    <LocalDateTime iso={m.dueAt} variant="date" />
                                  </td>
                                  <td className="px-4 py-3.5">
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
                                  {aiEnabled && (
                                    <td className="px-4 py-3.5 text-right">
                                      <button
                                        type="button"
                                        aria-expanded={isExpanded}
                                        onClick={() =>
                                          isExpanded
                                            ? setExpandedMilestoneAiId(null)
                                            : void loadMilestoneAiUpdate(m.id)
                                        }
                                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#102A43] transition-colors hover:border-[#0F766E] hover:bg-[#E6F4F2]/60 cursor-pointer"
                                      >
                                        <Sparkles
                                          className="h-3.5 w-3.5 text-[#0F766E]"
                                          aria-hidden="true"
                                        />
                                        {isExpanded ? "Hide AI Update" : "Explain Stage"}
                                      </button>
                                    </td>
                                  )}
                                </tr>
                                {aiEnabled && isExpanded && (
                                  <tr>
                                    <td colSpan={5} className="bg-[#F8FAFC]/80 px-4 py-4">
                                      <ClientMilestoneAiCard
                                        milestoneTitle={m.title}
                                        loading={milestoneAiLoadingId === m.id}
                                        errorMsg={milestoneAiErrors[m.id] ?? null}
                                        data={milestoneAiCache[m.id] ?? null}
                                        onRetry={() => void loadMilestoneAiUpdate(m.id, true)}
                                        onRefresh={() => void loadMilestoneAiUpdate(m.id, true)}
                                        onAskAssistant={handleAskAssistantFromMilestone}
                                      />
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )
              ) : (
                <div className="client-card p-5">
                  {overview.recentActivity.length === 0 ? (
                    <p className="text-sm leading-relaxed text-[#52677D]">
                      Updates appear here once your Project Manager approves finished work.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#D9E2EC]">
                      {overview.recentActivity.map((act) => (
                        <li key={act.id} className="py-3.5 first:pt-0 last:pb-0">
                          <Link
                            href={`/client/evidence/${act.submissionId}`}
                            className="group flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#102A43] group-hover:text-[#0F766E]">
                                {act.milestoneTitle}
                              </p>
                              <p className="mt-0.5 text-xs text-[#52677D]">
                                {act.projectName} · {act.siteName}
                              </p>
                              <p className="telemetry mt-1 text-xs font-medium text-[#0F766E]">
                                <LocalDateTime
                                  iso={act.approvedAt}
                                  variant="dateTime"
                                  prefix="Approved "
                                />
                              </p>
                            </div>
                            <ArrowRight
                              className="h-4 w-4 shrink-0 text-[#52677D] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]"
                              aria-hidden="true"
                            />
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
