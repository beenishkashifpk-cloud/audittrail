"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Download,
  FileText,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { Alert, Badge, Button } from "@/components/ui";
import { computeWeeklyPeriodWindow } from "@/lib/domain/ai-intelligence";
import {
  CLIENT_ASSISTANT_STARTER_QUESTIONS,
  buildClientDeterministicProgressFallback,
  type ClientAssistantResponsePayload,
  type ClientProgressSummaryResponse,
  type ClientWeeklyUpdateResponse,
} from "@/lib/domain/client-ai";
import { formatClientPlural } from "@/lib/domain/client-labels";
import type { ClientPortalOverview } from "@/lib/domain/client-portal";
import { sanitizeUserFacingDescription } from "@/lib/domain/display-text";
import { cn } from "@/lib/utils/cn";

export type ClientAiTab = "summary" | "assistant" | "weekly";

interface AssistantTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  payload?: ClientAssistantResponsePayload;
}

export interface ClientAiHubProps {
  overview: ClientPortalOverview;
  selectedProjectId: string;
  activeTab: ClientAiTab;
  onTabChange: (tab: ClientAiTab) => void;
  externalAssistantPrompt?: { seq: number; text: string } | null;
}

export function ClientAiHub({
  overview,
  selectedProjectId,
  activeTab,
  onTabChange,
  externalAssistantPrompt,
}: ClientAiHubProps) {
  const effectiveProjectId =
    selectedProjectId ||
    (overview.projects.length === 1 ? overview.projects[0].id : null);
  const scopeKey = effectiveProjectId ?? "portfolio";

  const focusedProject = effectiveProjectId
    ? overview.projects.find((p) => p.id === effectiveProjectId) ?? null
    : overview.projects.length === 1
    ? overview.projects[0] ?? null
    : null;

  const scopeLabel = focusedProject
    ? focusedProject.name
    : `My Projects (${overview.aggregate.assignedProjects})`;

  // Feature A: AI Project Progress Summary state keyed per project scope
  const [summaryByScope, setSummaryByScope] = React.useState<
    Record<string, ClientProgressSummaryResponse>
  >({});
  const [summaryLoading, setSummaryLoading] = React.useState(false);
  const [summaryError, setSummaryError] = React.useState<string | null>(null);

  // Feature D: AI Weekly Project Updates state keyed per project scope
  const [weeklyByScope, setWeeklyByScope] = React.useState<
    Record<string, ClientWeeklyUpdateResponse>
  >({});
  const [weeklyLoading, setWeeklyLoading] = React.useState(false);
  const [weeklyError, setWeeklyError] = React.useState<string | null>(null);

  // Feature C: Client AI Project Assistant state
  const turnSeqRef = React.useRef(0);
  const lastExternalSeqRef = React.useRef(0);
  const [questionInput, setQuestionInput] = React.useState("");
  const [turns, setTurns] = React.useState<AssistantTurn[]>([]);
  const [assistantLoading, setAssistantLoading] = React.useState(false);
  const [assistantError, setAssistantError] = React.useState<string | null>(
    null
  );
  const [lastFailedQuestion, setLastFailedQuestion] = React.useState<
    string | null
  >(null);

  // Stable deterministic local fallback derived directly from overview (zero AI calls)
  const localDeterministicSnapshot = React.useMemo(() => {
    const confirmedDelayCount = overview.projects.reduce(
      (sum, p) => sum + (p.penaltiesVisible ? p.recordedPenaltiesCount : 0),
      0
    );
    const delayVisibilityEnabled = overview.projects.some(
      (p) => p.penaltiesVisible
    );
    const completedTitles = overview.milestones
      .filter((m) => m.status === "approved")
      .map((m) => m.title)
      .slice(0, 10);
    const openMilestones = overview.milestones.filter(
      (m) => m.status !== "approved"
    );
    const nextOpen = openMilestones[0] ?? null;
    return {
      scopeType: focusedProject ? ("single_project" as const) : ("portfolio" as const),
      projectId: focusedProject?.id ?? null,
      projectName: scopeLabel,
      projectCode: focusedProject?.code ?? null,
      projectStatus: focusedProject?.status ?? "active",
      projectDescription: focusedProject
        ? sanitizeUserFacingDescription(focusedProject.description)
        : null,
      projectCount: overview.projects.length,
      siteCount: overview.projects.reduce((sum, p) => sum + p.siteCount, 0),
      siteNames: overview.projects
        .flatMap((p) => p.sites.map((s) => s.name))
        .slice(0, 10),
      totalMilestones: overview.aggregate.totalMilestones,
      completedMilestones: overview.aggregate.completedMilestones,
      pendingMilestones: overview.aggregate.pendingMilestones,
      progressPercent:
        overview.aggregate.totalMilestones > 0
          ? overview.aggregate.overallProgressPercent
          : null,
      approvedPhotosCount: overview.aggregate.approvedEvidenceCount,
      confirmedDelayCount,
      delayVisibilityEnabled,
      completedMilestoneTitles: completedTitles,
      currentOrNextMilestone: nextOpen
        ? {
            title: nextOpen.title,
            siteName: nextOpen.siteName,
            dueDate: nextOpen.dueAt.slice(0, 10),
            statusLabel: "In progress" as const,
            description: null,
          }
        : null,
      upcomingMilestones: openMilestones.slice(0, 6).map((m) => ({
        title: m.title,
        siteName: m.siteName,
        dueDate: m.dueAt.slice(0, 10),
        statusLabel: "In progress" as const,
      })),
      recentApprovedUpdates: overview.recentActivity.slice(0, 6).map((a) => ({
        milestoneTitle: a.milestoneTitle,
        projectName: a.projectName,
        siteName: a.siteName,
        approvedDate: a.approvedAt.slice(0, 10),
        submissionId: a.submissionId,
      })),
    };
  }, [overview, focusedProject, scopeLabel]);

  const localWeeklyPreview = React.useMemo(() => {
    const windowInfo = computeWeeklyPeriodWindow();
    const startMs = new Date(windowInfo.periodStartIso).getTime();
    const endMs = new Date(windowInfo.periodEndIso).getTime();
    const inPeriod = (iso: string | null | undefined) => {
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return Number.isFinite(t) && t >= startMs && t <= endMs;
    };
    const photosInWeek = overview.approvedEvidence.filter((e) =>
      inPeriod(e.approvedAt ?? e.receivedAt)
    );
    const completedInWeek = overview.milestones.filter(
      (m) => m.status === "approved" && inPeriod(m.approvedAt)
    );
    return {
      periodLabel: windowInfo.periodLabel,
      completedThisWeekCount: completedInWeek.length,
      approvedPhotosThisWeekCount: photosInWeek.length,
      confirmedDelayCount: localDeterministicSnapshot.confirmedDelayCount,
      delayVisibilityEnabled: localDeterministicSnapshot.delayVisibilityEnabled,
    };
  }, [overview, localDeterministicSnapshot]);

  async function handleGenerateProgressSummary(forceRegenerate = false) {
    if (summaryLoading) return;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await fetch("/api/ai/client/progress-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          forceRegenerate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setSummaryError(
          typeof json?.message === "string"
            ? json.message
            : "We could not prepare the summary right now. Please try again."
        );
        return;
      }
      setSummaryByScope((prev) => ({
        ...prev,
        [scopeKey]: json.data as ClientProgressSummaryResponse,
      }));
    } catch {
      setSummaryError("We could not reach the server. Please try again.");
    } finally {
      setSummaryLoading(false);
    }
  }

  async function handleGenerateWeeklyUpdate(forceRegenerate = false) {
    if (weeklyLoading) return;
    setWeeklyLoading(true);
    setWeeklyError(null);
    try {
      const res = await fetch("/api/ai/client/weekly-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          forceRegenerate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setWeeklyError(
          typeof json?.message === "string"
            ? json.message
            : "We could not create the weekly update right now. Please try again."
        );
        return;
      }
      setWeeklyByScope((prev) => ({
        ...prev,
        [scopeKey]: json.data as ClientWeeklyUpdateResponse,
      }));
    } catch {
      setWeeklyError("We could not reach the server. Please try again.");
    } finally {
      setWeeklyLoading(false);
    }
  }

  const submitAssistantQuestion = React.useCallback(
    async (rawQuestion: string) => {
      const clean = rawQuestion.trim();
      if (clean.length < 3 || assistantLoading) return;

      const historyToSend = turns.slice(-4).map((t) => ({
        role: t.role,
        text: t.text,
      }));

      turnSeqRef.current += 1;
      const userId = `cu-${turnSeqRef.current}`;
      setTurns((prev) => [...prev, { id: userId, role: "user", text: clean }]);
      setQuestionInput("");
      setAssistantError(null);
      setLastFailedQuestion(null);
      setAssistantLoading(true);

      try {
        const res = await fetch("/api/ai/client/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: clean,
            projectId: effectiveProjectId,
            history: historyToSend,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok || !json.data) {
          setAssistantError(
            typeof json?.message === "string"
              ? json.message
              : "We could not answer that right now. Please try again."
          );
          setLastFailedQuestion(clean);
          return;
        }
        const payload = json.data as ClientAssistantResponsePayload;
        turnSeqRef.current += 1;
        const assistantId = `ca-${turnSeqRef.current}`;
        setTurns((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            text: payload.answer,
            payload,
          },
        ]);
      } catch {
        setAssistantError("We could not reach the server. Please try again.");
        setLastFailedQuestion(clean);
      } finally {
        setAssistantLoading(false);
      }
    },
    [assistantLoading, effectiveProjectId, turns]
  );

  React.useEffect(() => {
    if (
      externalAssistantPrompt &&
      externalAssistantPrompt.seq !== lastExternalSeqRef.current
    ) {
      lastExternalSeqRef.current = externalAssistantPrompt.seq;
      void submitAssistantQuestion(externalAssistantPrompt.text);
    }
  }, [externalAssistantPrompt, submitAssistantQuestion]);

  function handlePrintWeeklyReport() {
    if (typeof window === "undefined") return;
    document.body.classList.add("printing-client-weekly-report");
    const cleanup = () => {
      document.body.classList.remove("printing-client-weekly-report");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    window.setTimeout(cleanup, 1500);
  }

  const activeSummary = summaryByScope[scopeKey] ?? null;
  const activeWeekly = weeklyByScope[scopeKey] ?? null;
  const fallbackSummary = buildClientDeterministicProgressFallback(
    localDeterministicSnapshot
  );

  return (
    <section
      id="client-ai-insights"
      aria-labelledby="heading-client-ai-insights"
      className="client-ai-card scroll-mt-24"
    >
      {/* Navy Brand Header */}
      <div className="client-ai-header client-no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Sparkles className="h-4 w-4 text-[#F4B740]" aria-hidden="true" />
          <h2
            id="heading-client-ai-insights"
            className="font-headline text-base font-bold text-white"
          >
            Project AI Insights
          </h2>
          <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-[#F8FAFC]">
            AI Summary · View Only
          </span>
        </div>

        <span className="text-xs font-medium text-[#D9E2EC]">
          Scope: <strong className="text-white">{scopeLabel}</strong>
        </span>
      </div>

      {/* Tab Navigation Bar */}
      <div className="client-no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#D9E2EC] bg-white px-4 py-3 sm:px-5">
        <div
          role="tablist"
          aria-label="Client AI views"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              { id: "summary", label: "Progress Summary", icon: Sparkles },
              { id: "assistant", label: "Project Assistant", icon: MessageSquare },
              { id: "weekly", label: "Weekly Update", icon: CalendarRange },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-client-ai-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`panel-client-ai-${tab.id}`}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors cursor-pointer",
                  active
                    ? "border-[#102A43] bg-[#102A43] text-white"
                    : "border-[#CBD5E1] bg-[#F8FAFC] text-[#102A43] hover:bg-[#EDF2F7]"
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-[#F4B740]" : "text-[#52677D]"
                  )}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: AI PROJECT PROGRESS SUMMARY (Feature A) */}
      {activeTab === "summary" && (
        <div
          id="panel-client-ai-summary"
          role="tabpanel"
          aria-labelledby="tab-client-ai-summary"
          className="client-no-print space-y-4 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-4">
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                Verified Project Baseline
              </p>
              <p className="text-sm font-semibold text-[#102A43]">
                {overview.aggregate.completedMilestones} of{" "}
                {overview.aggregate.totalMilestones} stages approved (
                {overview.aggregate.overallProgressPercent}%) ·{" "}
                {formatClientPlural(
                  overview.aggregate.approvedEvidenceCount,
                  "approved photo"
                )}
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              loading={summaryLoading}
              onClick={() =>
                void handleGenerateProgressSummary(Boolean(activeSummary?.aiSummary))
              }
              className="client-btn-navy min-h-[42px] px-4 text-sm"
            >
              {activeSummary?.aiSummary ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4 text-[#F4B740]" aria-hidden="true" />
              )}
              {activeSummary?.aiSummary
                ? "Refresh AI Summary"
                : "Generate AI Summary"}
            </Button>
          </div>

          {summaryLoading && (
            <div
              className="space-y-3 rounded-xl border border-[#D9E2EC] bg-white p-5"
              role="status"
              aria-live="polite"
            >
              <p className="text-sm font-semibold text-[#102A43]">
                Preparing a plain-English summary from your confirmed project records...
              </p>
              <div className="h-4 w-2/3 animate-pulse rounded bg-[#EDF2F7]" />
              <div className="h-4 w-full animate-pulse rounded bg-[#EDF2F7]" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-[#EDF2F7]" />
            </div>
          )}

          {!summaryLoading && summaryError && (
            <Alert tone="warning" title="AI Summary unavailable right now">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{summaryError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleGenerateProgressSummary(false)}
                >
                  Try again
                </Button>
              </div>
            </Alert>
          )}

          {!summaryLoading && activeSummary && !activeSummary.available && (
            <div className="space-y-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-4">
              <p className="text-sm font-medium text-[#334E68]">
                {activeSummary.unavailableReason ??
                  "AI summaries are temporarily unavailable. Verified project details appear below."}
              </p>
              <p className="text-sm leading-relaxed text-[#102A43]">
                {fallbackSummary.overall_progress_summary}
              </p>
            </div>
          )}

          {!summaryLoading && !activeSummary && !summaryError && (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm leading-relaxed text-[#334E68]">
              <p className="font-semibold text-[#102A43]">
                {fallbackSummary.headline}
              </p>
              <p className="mt-1">{fallbackSummary.overall_progress_summary}</p>
              <p className="mt-2 text-xs text-[#52677D]">
                Select <strong>Generate AI Summary</strong> above for an expanded milestone, delay, and next-steps explanation.
              </p>
            </div>
          )}

          {!summaryLoading && activeSummary?.available && activeSummary.aiSummary && (
            <div className="space-y-4 rounded-xl border border-[#D9E2EC] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                <div className="space-y-1">
                  <Badge tone="info">AI-Generated Summary</Badge>
                  <h3 className="font-headline text-base font-bold text-[#102A43]">
                    {activeSummary.aiSummary.headline}
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                    Overall Progress
                  </p>
                  <p className="text-sm leading-relaxed text-[#334E68]">
                    {activeSummary.aiSummary.overall_progress_summary}
                  </p>
                </div>

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                    Completed Milestones
                  </p>
                  <p className="text-sm leading-relaxed text-[#334E68]">
                    {activeSummary.aiSummary.completed_milestones_summary}
                  </p>
                </div>

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                    Current &amp; Upcoming Work
                  </p>
                  <p className="text-sm leading-relaxed text-[#334E68]">
                    {activeSummary.aiSummary.current_and_upcoming_summary}
                  </p>
                </div>

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                    Delays &amp; Project Updates
                  </p>
                  <p className="text-sm leading-relaxed text-[#334E68]">
                    {activeSummary.aiSummary.delays_and_changes_summary}
                  </p>
                </div>
              </div>

              {activeSummary.aiSummary.what_to_expect_next.length > 0 && (
                <div className="rounded-lg border border-[#B2DFD9] bg-[#E6F4F2]/60 p-4 space-y-1.5">
                  <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                    What to Expect Next
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-[#102A43]">
                    {activeSummary.aiSummary.what_to_expect_next.map((step, i) => (
                      <li key={`next-${i}`}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}

              {activeSummary.aiSummary.data_confidence_note && (
                <p className="text-xs leading-relaxed text-[#52677D]">
                  <strong>Note on confirmed details:</strong>{" "}
                  {activeSummary.aiSummary.data_confidence_note}
                </p>
              )}
            </div>
          )}

          <p className="text-xs leading-relaxed text-[#52677D]">
            AI explanations summarize your confirmed project records. Official progress and approvals come exclusively from your Project Manager.
          </p>
        </div>
      )}

      {/* TAB 2: CLIENT AI PROJECT ASSISTANT (Feature C) */}
      {activeTab === "assistant" && (
        <div
          id="panel-client-ai-assistant"
          role="tabpanel"
          aria-labelledby="tab-client-ai-assistant"
          className="client-no-print space-y-4 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-[#102A43]">
                Ask about your project milestones, updates, or approved photos
              </p>
              <p className="text-xs text-[#52677D]">
                Uses only confirmed records from projects shared with you.
              </p>
            </div>
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTurns([]);
                  setAssistantError(null);
                  setLastFailedQuestion(null);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334E68] hover:border-[#102A43] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset chat
              </button>
            )}
          </div>

          {/* 6 Client Starter Questions */}
          <div className="flex flex-wrap gap-2">
            {CLIENT_ASSISTANT_STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={assistantLoading}
                onClick={() => void submitAssistantQuestion(q)}
                className="inline-flex min-h-[40px] items-center rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-1.5 text-left text-xs font-semibold text-[#102A43] transition-colors hover:border-[#0F766E] hover:bg-[#E6F4F2]/60 disabled:opacity-60 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Conversation Messages */}
          {turns.length > 0 && (
            <div className="space-y-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-4">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={cn(
                    "rounded-xl px-4 py-3 text-sm",
                    turn.role === "user"
                      ? "ml-auto max-w-2xl bg-[#102A43] text-white"
                      : "max-w-3xl border border-[#D9E2EC] bg-white text-[#102A43] space-y-2.5"
                  )}
                >
                  {turn.role === "assistant" && (
                    <div className="flex items-center gap-2">
                      <Badge tone="info">AI Assistant</Badge>
                    </div>
                  )}
                  <p className="leading-relaxed whitespace-pre-line">
                    {turn.text}
                  </p>

                  {turn.payload?.missingInformationNote && (
                    <p className="rounded-lg border border-[#F4D685] bg-[#FEF7E0] px-3 py-2 text-xs text-[#78350F]">
                      {turn.payload.missingInformationNote}
                    </p>
                  )}

                  {turn.payload && turn.payload.actionLinks.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {turn.payload.actionLinks.map((link) => (
                        <Link
                          key={`${turn.id}-${link.href}`}
                          href={link.href}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#0F766E]/30 bg-[#E6F4F2] px-3 py-1 text-xs font-semibold text-[#0B5F59] hover:border-[#0F766E]"
                        >
                          <span>{link.label}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {turn.payload && turn.payload.followUpQuestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-[#E2E8F0] pt-2.5">
                      {turn.payload.followUpQuestions.map((fq) => (
                        <button
                          key={fq}
                          type="button"
                          disabled={assistantLoading}
                          onClick={() => void submitAssistantQuestion(fq)}
                          className="inline-flex min-h-[34px] items-center rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#334E68] hover:border-[#102A43] hover:text-[#102A43] cursor-pointer"
                        >
                          {fq}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {assistantLoading && (
                <div
                  className="rounded-xl border border-[#D9E2EC] bg-white px-4 py-3 text-sm font-medium text-[#334E68]"
                  role="status"
                  aria-live="polite"
                >
                  Checking your confirmed project details...
                </div>
              )}

              {assistantError && (
                <Alert tone="warning" title="Assistant temporarily unavailable">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{assistantError}</span>
                    {lastFailedQuestion && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          void submitAssistantQuestion(lastFailedQuestion)
                        }
                      >
                        Try again
                      </Button>
                    )}
                  </div>
                </Alert>
              )}
            </div>
          )}

          {turns.length === 0 && assistantLoading && (
            <div
              className="rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] px-4 py-3 text-sm font-medium text-[#334E68]"
              role="status"
              aria-live="polite"
            >
              Checking your confirmed project details...
            </div>
          )}

          {/* Question Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitAssistantQuestion(questionInput);
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <label htmlFor="client-ai-assistant-input" className="sr-only">
              Ask a question about your project
            </label>
            <input
              id="client-ai-assistant-input"
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ask about completed milestones, next steps, or recent project updates..."
              maxLength={400}
              disabled={assistantLoading}
              className="min-h-[44px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#102A43] placeholder:text-[#627D98] focus:border-[#102A43]"
            />
            <Button
              type="submit"
              disabled={assistantLoading || questionInput.trim().length < 3}
              loading={assistantLoading}
              className="client-btn-navy min-h-[44px] px-4 text-sm"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Ask Assistant
            </Button>
          </form>

          <p className="text-xs leading-relaxed text-[#52677D]">
            Assistant answers use only your confirmed project information and never modify schedules, milestones, or approvals.
          </p>
        </div>
      )}

      {/* TAB 3: AI WEEKLY PROJECT UPDATES (Feature D) */}
      {activeTab === "weekly" && (
        <div
          id="panel-client-ai-weekly"
          role="tabpanel"
          aria-labelledby="tab-client-ai-weekly"
          className="space-y-4 p-4 sm:p-5"
        >
          {/* Action Toolbar */}
          <div className="client-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-4">
            <div className="space-y-0.5">
              <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                Reporting Period
              </p>
              <p className="text-sm font-semibold text-[#102A43]">
                {activeWeekly?.snapshot.periodLabel ?? localWeeklyPreview.periodLabel}{" "}
                · {scopeLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                loading={weeklyLoading}
                onClick={() =>
                  void handleGenerateWeeklyUpdate(Boolean(activeWeekly?.aiWeekly))
                }
                className="min-h-[40px] border-0 bg-[#F4B740] px-4 text-sm font-bold text-[#102A43] hover:bg-[#E5A72E]"
              >
                {activeWeekly?.aiWeekly ? (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <FileText className="h-4 w-4" aria-hidden="true" />
                )}
                {activeWeekly?.aiWeekly
                  ? "Refresh Weekly Update"
                  : "Generate Weekly Update"}
              </Button>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handlePrintWeeklyReport}
                className="min-h-[40px] px-3.5 text-sm"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Print / Save PDF
              </Button>
            </div>
          </div>

          {weeklyError && (
            <Alert tone="warning" title="Weekly update unavailable right now">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{weeklyError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleGenerateWeeklyUpdate(false)}
                >
                  Try again
                </Button>
              </div>
            </Alert>
          )}

          {/* Printable Client Weekly Report Document */}
          <div className="client-printable-report space-y-4 rounded-xl border border-[#D9E2EC] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div>
                <p className="text-xs font-bold tracking-wide text-[#0F766E] uppercase">
                  AuditTrail Client Weekly Update
                </p>
                <h3 className="mt-0.5 font-headline text-lg font-bold text-[#102A43]">
                  {activeWeekly?.snapshot.projectName ?? scopeLabel}
                </h3>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs font-semibold text-[#52677D]">
                  Reporting Period
                </p>
                <p className="telemetry text-sm font-semibold text-[#102A43]">
                  {activeWeekly?.snapshot.periodLabel ??
                    localWeeklyPreview.periodLabel}
                </p>
              </div>
            </div>

            {/* Verified Weekly Metrics Grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#52677D] uppercase">
                  Done This Period
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#0F766E]">
                  {activeWeekly?.snapshot.completedThisWeekCount ??
                    localWeeklyPreview.completedThisWeekCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#52677D] uppercase">
                  Approved Photos
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {activeWeekly?.snapshot.approvedPhotosThisWeekCount ??
                    localWeeklyPreview.approvedPhotosThisWeekCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#52677D] uppercase">
                  Overall Progress
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {overview.aggregate.totalMilestones > 0
                    ? `${overview.aggregate.overallProgressPercent}%`
                    : "—"}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#52677D] uppercase">
                  Remaining Stages
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {overview.aggregate.pendingMilestones}
                </p>
              </div>
            </div>

            {weeklyLoading && (
              <div className="space-y-3 py-2" role="status" aria-live="polite">
                <p className="text-sm font-semibold text-[#102A43]">
                  Generating your weekly client update...
                </p>
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#EDF2F7]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#EDF2F7]" />
              </div>
            )}

            {!weeklyLoading && activeWeekly && !activeWeekly.available && (
              <div className="rounded-lg border border-[#D9E2EC] bg-[#F8FAFC] p-4 text-sm text-[#334E68]">
                {activeWeekly.unavailableReason ??
                  "AI weekly commentary is temporarily unavailable. Confirmed reporting figures appear above."}
              </div>
            )}

            {!weeklyLoading && !activeWeekly && !weeklyError && (
              <div className="client-no-print rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm leading-relaxed text-[#334E68]">
                Click <strong>Generate Weekly Update</strong> above to create an AI-written weekly summary for{" "}
                <strong>{localWeeklyPreview.periodLabel}</strong>, or use{" "}
                <strong>Print / Save PDF</strong> anytime.
              </div>
            )}

            {!weeklyLoading && activeWeekly?.available && activeWeekly.aiWeekly && (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">AI Weekly Summary</Badge>
                  </div>
                  <p className="text-sm leading-relaxed text-[#102A43]">
                    {activeWeekly.aiWeekly.executive_summary}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                      Completed During Period
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {activeWeekly.aiWeekly.completed_this_period}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Milestone Status Updates
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {activeWeekly.aiWeekly.milestone_status_updates}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Client-Visible Updates
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {activeWeekly.aiWeekly.client_visible_updates}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                      Schedule &amp; Delays
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {activeWeekly.aiWeekly.delays_and_schedule_note}
                    </p>
                  </div>
                </div>

                {activeWeekly.aiWeekly.upcoming_activities.length > 0 && (
                  <div className="rounded-lg border border-[#B2DFD9] bg-[#E6F4F2]/60 p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                      Upcoming Activities &amp; Next Steps
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-[#102A43]">
                      {activeWeekly.aiWeekly.upcoming_activities.map(
                        (item, idx) => (
                          <li key={`wup-${idx}`}>{item}</li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {activeWeekly.aiWeekly.items_requiring_client_attention.length > 0 && (
                  <div className="rounded-lg border border-[#F4D685] bg-[#FEF7E0] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#78350F] uppercase">
                      Items for Your Attention
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-[#78350F]">
                      {activeWeekly.aiWeekly.items_requiring_client_attention.map(
                        (item, idx) => (
                          <li key={`wattn-${idx}`}>{item}</li>
                        )
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <p className="flex items-center gap-1.5 border-t border-[#E2E8F0] pt-3 text-xs leading-relaxed text-[#52677D]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              Weekly update generated strictly from confirmed client-visible project milestones and manager-approved updates.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
