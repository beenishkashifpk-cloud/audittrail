"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { Alert, Badge, LocalDateTime, type BadgeTone } from "@/components/ui";
import {
  ManagerActionButton,
  ManagerSlidingTabs,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import {
  SUGGESTED_ASSISTANT_QUESTIONS,
  buildDeterministicBriefText,
  type BriefPriority,
} from "@/lib/domain/ai-ui";
import type {
  AssistantAnswerPayload,
  ProjectBriefResponsePayload,
  WeeklyReportResponsePayload,
} from "@/lib/domain/ai-intelligence";
import { pluralize } from "@/lib/domain/manager-labels";
import { cn } from "@/lib/utils/cn";

export interface IntelligenceProjectOption {
  id: string;
  name: string;
  code: string | null;
}

export type IntelligenceTabId = "brief" | "assistant" | "weekly";

interface AssistantTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  payload?: AssistantAnswerPayload;
}

export interface AiIntelligenceCenterProps {
  projects: IntelligenceProjectOption[];
  initialProjectId?: string | null;
  initialTab?: IntelligenceTabId;
  initialBrief: ProjectBriefResponsePayload;
  initialWeeklyReport: WeeklyReportResponsePayload;
}

function getPriorityBadge(priority: BriefPriority): {
  tone: BadgeTone;
  label: string;
} {
  switch (priority) {
    case "high":
      return { tone: "danger", label: "Needs review" };
    case "medium":
      return { tone: "warning", label: "Monitor" };
    case "low":
    default:
      return { tone: "neutral", label: "Note" };
  }
}

export function AiIntelligenceCenter({
  projects,
  initialProjectId = null,
  initialTab = "brief",
  initialBrief,
  initialWeeklyReport,
}: AiIntelligenceCenterProps) {
  const validInitialProject =
    initialProjectId && projects.some((p) => p.id === initialProjectId)
      ? initialProjectId
      : "";

  const [selectedProjectId, setSelectedProjectId] =
    React.useState<string>(validInitialProject);
  const [activeTab, setActiveTab] =
    React.useState<IntelligenceTabId>(initialTab);

  // Brief state (Feature B)
  const [briefData, setBriefData] =
    React.useState<ProjectBriefResponsePayload>(initialBrief);
  const [briefLoading, setBriefLoading] = React.useState(false);
  const [briefSwitching, setBriefSwitching] = React.useState(false);
  const [briefError, setBriefError] = React.useState<string | null>(null);
  const { succeeded: briefSuccess, markSuccess: markBriefSuccess } =
    useTransientSuccess();
  const { succeeded: weeklySuccess, markSuccess: markWeeklySuccess } =
    useTransientSuccess();
  const { succeeded: assistantSuccess, markSuccess: markAssistantSuccess } =
    useTransientSuccess();

  // Weekly report state (Feature D)
  const [weeklyData, setWeeklyData] =
    React.useState<WeeklyReportResponsePayload>(initialWeeklyReport);
  const [weeklyLoading, setWeeklyLoading] = React.useState(false);
  const [weeklySwitching, setWeeklySwitching] = React.useState(false);
  const [weeklyError, setWeeklyError] = React.useState<string | null>(null);

  // Assistant state (Feature C)
  const turnSeqRef = React.useRef(0);
  const [questionInput, setQuestionInput] = React.useState("");
  const [turns, setTurns] = React.useState<AssistantTurn[]>([]);
  const [assistantLoading, setAssistantLoading] = React.useState(false);
  const [assistantError, setAssistantError] = React.useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = React.useState<string | null>(
    null
  );

  const selectedProjectLabel = React.useMemo(() => {
    if (!selectedProjectId) {
      return projects.length === 1
        ? projects[0].name
        : `All assigned projects (${projects.length})`;
    }
    return (
      projects.find((p) => p.id === selectedProjectId)?.name ?? "Selected project"
    );
  }, [projects, selectedProjectId]);

  const effectiveScopeProjectId =
    selectedProjectId || (projects.length === 1 ? projects[0].id : null);

  async function handleProjectScopeChange(nextId: string) {
    setSelectedProjectId(nextId);
    setBriefError(null);
    setWeeklyError(null);
    setAssistantError(null);

    const query = nextId ? `?projectId=${encodeURIComponent(nextId)}` : "";
    setBriefSwitching(true);
    setWeeklySwitching(true);

    try {
      const [briefRes, weeklyRes] = await Promise.all([
        fetch(`/api/manager/ai-intelligence/brief${query}`, { cache: "no-store" }),
        fetch(`/api/manager/ai-intelligence/weekly-report${query}`, {
          cache: "no-store",
        }),
      ]);
      const briefJson = await briefRes.json().catch(() => null);
      const weeklyJson = await weeklyRes.json().catch(() => null);

      if (briefRes.ok && briefJson?.ok && briefJson.data) {
        setBriefData(briefJson.data as ProjectBriefResponsePayload);
      } else {
        setBriefError(
          typeof briefJson?.message === "string"
            ? briefJson.message
            : "Something went wrong. Please try again."
        );
      }

      if (weeklyRes.ok && weeklyJson?.ok && weeklyJson.data) {
        setWeeklyData(weeklyJson.data as WeeklyReportResponsePayload);
      } else {
        setWeeklyError(
          typeof weeklyJson?.message === "string"
            ? weeklyJson.message
            : "Something went wrong. Please try again."
        );
      }
    } catch {
      setBriefError("Something went wrong. Please try again.");
      setWeeklyError("Something went wrong. Please try again.");
    } finally {
      setBriefSwitching(false);
      setWeeklySwitching(false);
    }
  }

  async function handleGenerateBrief(forceRegenerate = false) {
    if (briefLoading) return;
    setBriefLoading(true);
    setBriefError(null);
    try {
      const res = await fetch("/api/manager/ai-intelligence/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveScopeProjectId,
          forceRegenerate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setBriefError(
          typeof json?.message === "string"
            ? json.message
            : "We couldn't generate the summary right now. Please try again."
        );
        return;
      }
      setBriefData(json.data as ProjectBriefResponsePayload);
      markBriefSuccess();
    } catch {
      setBriefError("Something went wrong. Please try again.");
    } finally {
      setBriefLoading(false);
    }
  }

  async function handleGenerateWeeklyReport(forceRegenerate = false) {
    if (weeklyLoading) return;
    setWeeklyLoading(true);
    setWeeklyError(null);
    try {
      const res = await fetch("/api/manager/ai-intelligence/weekly-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveScopeProjectId,
          forceRegenerate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setWeeklyError(
          typeof json?.message === "string"
            ? json.message
            : "We couldn't generate the summary right now. Please try again."
        );
        return;
      }
      setWeeklyData(json.data as WeeklyReportResponsePayload);
      markWeeklySuccess();
    } catch {
      setWeeklyError("Something went wrong. Please try again.");
    } finally {
      setWeeklyLoading(false);
    }
  }

  async function submitAssistantQuestion(rawQuestion: string) {
    const cleanQuestion = rawQuestion.trim();
    if (cleanQuestion.length < 3 || assistantLoading) return;

    const historyToSend = turns.slice(-4).map((t) => ({
      role: t.role,
      text: t.text,
    }));

    turnSeqRef.current += 1;
    const userTurnId = `u-${turnSeqRef.current}`;
    setTurns((prev) => [
      ...prev,
      { id: userTurnId, role: "user", text: cleanQuestion },
    ]);
    setQuestionInput("");
    setAssistantError(null);
    setLastFailedQuestion(null);
    setAssistantLoading(true);

    try {
      const res = await fetch("/api/manager/ai-intelligence/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: cleanQuestion,
          projectId: effectiveScopeProjectId,
          history: historyToSend,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setAssistantError(
          typeof json?.message === "string"
            ? json.message
            : "We couldn't generate an answer right now. Please try again."
        );
        setLastFailedQuestion(cleanQuestion);
        return;
      }

      const payload = json.data as AssistantAnswerPayload;
      turnSeqRef.current += 1;
      const assistantTurnId = `a-${turnSeqRef.current}`;
      setTurns((prev) => [
        ...prev,
        {
          id: assistantTurnId,
          role: "assistant",
          text: payload.answer,
          payload,
        },
      ]);
      markAssistantSuccess();
    } catch {
      setAssistantError("Something went wrong. Please try again.");
      setLastFailedQuestion(cleanQuestion);
    } finally {
      setAssistantLoading(false);
    }
  }

  function handleDownloadWeeklyPdf() {
    if (typeof window === "undefined") return;
    document.body.classList.add("printing-weekly-report");
    const cleanup = () => {
      document.body.classList.remove("printing-weekly-report");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    window.setTimeout(cleanup, 1500);
  }

  const briefSnapshot = briefData.snapshot;
  const briefFallback = buildDeterministicBriefText(briefSnapshot);
  const weeklySnapshot = weeklyData.snapshot;

  return (
    <section
      id="project-intelligence"
      aria-labelledby="heading-project-intelligence"
      className="manager-ai-card scroll-mt-24"
    >
      {/* Navy Brand Header */}
      <div className="manager-ai-header manager-no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Sparkles className="h-4 w-4 text-[#F4B740]" aria-hidden="true" />
          <h2
            id="heading-project-intelligence"
            className="font-headline text-base font-bold text-white"
          >
            Manager Intelligence Center
          </h2>
          <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-[#F8FAFC]">
            Suggested observations
          </span>
        </div>

        <span className="telemetry text-xs font-medium text-[#D9E2EC]">
          {briefData.dailyRemaining}/{briefData.dailyLimit} smart checks left today
        </span>
      </div>

      {/* Controls Subbar: Project Selector + Clean Tablist */}
      <div className="manager-no-print flex flex-col gap-3 border-b border-[#CBD5E1] bg-white px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <ManagerSlidingTabs
          ariaLabel="Project intelligence views"
          variant="panel"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: "brief",
              label: "Progress Brief",
              icon: Sparkles,
              id: "tab-intel-brief",
              controlsId: "panel-intel-brief",
            },
            {
              value: "assistant",
              label: "Manager Assistant",
              icon: MessageSquare,
              id: "tab-intel-assistant",
              controlsId: "panel-intel-assistant",
            },
            {
              value: "weekly",
              label: "Weekly Report",
              icon: CalendarRange,
              id: "tab-intel-weekly",
              controlsId: "panel-intel-weekly",
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="intel-project-scope"
            className="text-xs font-semibold text-[#334E68]"
          >
            Scope:
          </label>
          <select
            id="intel-project-scope"
            value={selectedProjectId}
            onChange={(e) => void handleProjectScopeChange(e.target.value)}
            disabled={briefSwitching || weeklySwitching || projects.length === 0}
            className="min-h-[40px] max-w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-medium text-[#102A43] focus:border-[#102A43] sm:min-w-[220px]"
          >
            {projects.length > 1 && (
              <option value="">All assigned projects ({projects.length})</option>
            )}
            {projects.length === 0 && <option value="">No assigned projects</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.code ? ` (${p.code})` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* PANEL 1: PROGRESS & DELAY BRIEF */}
      {activeTab === "brief" && (
        <div
          id="panel-intel-brief"
          role="tabpanel"
          aria-labelledby="tab-intel-brief"
          className="manager-no-print space-y-4 p-4 sm:p-5"
        >
          {/* Verified Project Numbers Strip (Always Deterministic from DB) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Progress
              </p>
              <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                {briefSnapshot.completionPercent !== null
                  ? `${briefSnapshot.completionPercent}%`
                  : "—"}
              </p>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Completed
              </p>
              <p className="telemetry mt-1 text-xl font-bold text-[#0F766E]">
                {briefSnapshot.completedMilestones}
              </p>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Pending
              </p>
              <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                {briefSnapshot.pendingMilestones}
              </p>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Overdue
              </p>
              <p
                className={cn(
                  "telemetry mt-1 text-xl font-bold",
                  briefSnapshot.overdueMilestones > 0
                    ? "text-[#B42318]"
                    : "text-[#102A43]"
                )}
              >
                {briefSnapshot.overdueMilestones}
              </p>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Waiting Review
              </p>
              <p
                className={cn(
                  "telemetry mt-1 text-xl font-bold",
                  briefSnapshot.pendingReviewSubmissions > 0
                    ? "text-[#92400E]"
                    : "text-[#102A43]"
                )}
              >
                {briefSnapshot.pendingReviewSubmissions}
              </p>
            </div>
            <div className="rounded-lg border border-[#CBD5E1] bg-white p-3">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Weather Checks
              </p>
              <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                {briefSnapshot.hasWeatherData
                  ? briefSnapshot.verifiedWeatherDaysCount
                  : "None"}
              </p>
            </div>
          </div>

          {briefError && (
            <Alert tone="warning" title="We couldn't generate the summary">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{briefError}</span>
                <ManagerActionButton
                  size="sm"
                  tone="glass"
                  loading={briefLoading}
                  loadingLabel="Retrying..."
                  onClick={() => void handleGenerateBrief(false)}
                >
                  Try again
                </ManagerActionButton>
              </div>
            </Alert>
          )}

          {briefLoading || briefSwitching ? (
            <div
              className="space-y-3 rounded-xl border border-[#CBD5E1] bg-white p-5"
              role="status"
              aria-live="polite"
            >
              <p className="text-sm font-semibold text-[#102A43]">
                Preparing your progress summary...
              </p>
              <div className="h-4 w-3/4 animate-pulse rounded bg-[#EDF2F7]" />
              <div className="h-4 w-full animate-pulse rounded bg-[#EDF2F7]" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-[#EDF2F7]" />
            </div>
          ) : !briefData.aiSummary ? (
            <div className="rounded-xl border border-[#CBD5E1] bg-white p-5 space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                  Current Status Overview
                </p>
                <p className="text-base font-semibold text-[#102A43]">
                  {briefFallback.headline}
                </p>
                <p className="text-sm leading-relaxed text-[#334E68]">
                  {briefFallback.overallProgress} {briefFallback.milestoneAndBacklog}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3.5">
                <p className="text-sm text-[#486581]">
                  {briefSnapshot.totalMilestones === 0
                    ? "Add milestones to get a full progress and delay summary."
                    : "Create an easy-to-read brief explaining progress, delays, weather notes, and what to check next."}
                </p>
                <ManagerActionButton
                  size="sm"
                  tone="amber"
                  beam
                  shimmer
                  magnetic
                  loading={briefLoading}
                  loadingLabel="Creating Brief..."
                  succeeded={briefSuccess}
                  successLabel="Brief Ready"
                  onClick={() => void handleGenerateBrief(false)}
                  disabled={briefData.dailyRemaining === 0 && projects.length > 0 && briefSnapshot.totalMilestones > 0}
                  className="min-h-[40px] px-4 text-sm"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Create Progress Brief
                </ManagerActionButton>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#CBD5E1] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          briefData.aiSummary.insufficient_data
                            ? "neutral"
                            : briefSnapshot.overdueMilestones > 0
                            ? "warning"
                            : "verified"
                        }
                      >
                        {briefData.aiSummary.insufficient_data
                          ? "More details needed"
                          : "Suggested summary"}
                      </Badge>
                      {briefData.generatedAt && (
                        <LocalDateTime
                          iso={briefData.generatedAt}
                          variant="dateTime"
                          prefix="Updated "
                          className="telemetry text-xs text-[#486581]"
                        />
                      )}
                    </div>
                    <h3 className="font-headline text-base font-bold text-[#102A43]">
                      {briefData.aiSummary.headline}
                    </h3>
                  </div>

                  <ManagerActionButton
                    size="sm"
                    tone="glass"
                    shimmer
                    loading={briefLoading}
                    loadingLabel="Refreshing..."
                    succeeded={briefSuccess}
                    successLabel="Brief Updated"
                    onClick={() => void handleGenerateBrief(true)}
                    disabled={briefLoading}
                    className="min-h-[38px]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh Brief
                  </ManagerActionButton>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Overall Progress
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {briefData.aiSummary.overall_progress_summary}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Milestones &amp; Review Backlog
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {briefData.aiSummary.milestone_and_backlog_summary}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Verified Weather &amp; Delays
                    </p>
                    <p className="text-sm leading-relaxed text-[#334E68]">
                      {briefData.aiSummary.weather_and_delay_summary}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
                    <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      Items Needing Attention
                    </p>
                    {briefData.aiSummary.attention_items.length === 0 ? (
                      <p className="text-sm text-[#486581]">
                        No urgent issues flagged in the current project snapshot.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {briefData.aiSummary.attention_items.map((item, idx) => {
                          const p = getPriorityBadge(item.priority);
                          return (
                            <li
                              key={`attn-${idx}`}
                              className="flex items-start justify-between gap-2 text-sm text-[#334E68]"
                            >
                              <span>
                                <strong className="text-[#102A43]">{item.title}:</strong>{" "}
                                {item.reason}
                              </span>
                              <Badge tone={p.tone}>{p.label}</Badge>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>

                {briefData.aiSummary.recommended_next_steps.length > 0 && (
                  <div className="rounded-lg border border-[#99DFD7] bg-[#E6F4F2]/60 p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Recommended Next Steps
                    </p>
                    <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#102A43]">
                      {briefData.aiSummary.recommended_next_steps.map((step, idx) => (
                        <li key={`step-${idx}`}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="text-xs leading-relaxed text-[#486581]">
                  Suggested summary prepared from your current project information. Approvals, retake requests, and delay decisions always remain under your control.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PANEL 2: AI MANAGER ASSISTANT */}
      {activeTab === "assistant" && (
        <div
          id="panel-intel-assistant"
          role="tabpanel"
          aria-labelledby="tab-intel-assistant"
          className="manager-no-print space-y-4 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-[#334E68]">
              Asking about:{" "}
              <strong className="text-[#102A43]">{selectedProjectLabel}</strong>
            </p>
            {turns.length > 0 && (
              <ManagerActionButton
                size="sm"
                tone="glass"
                onClick={() => {
                  setTurns([]);
                  setAssistantError(null);
                  setLastFailedQuestion(null);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Clear conversation
              </ManagerActionButton>
            )}
          </div>

          {/* Starter Questions */}
          <div className="space-y-2">
            <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
              Suggested questions
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_ASSISTANT_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={assistantLoading}
                  onClick={() => void submitAssistantQuestion(q)}
                  className="manager-chip inline-flex min-h-[38px] items-center rounded-full border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-left text-sm font-medium text-[#102A43] hover:border-[#0F766E] hover:bg-[#E6F4F2]/60 disabled:opacity-50 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Conversation Area */}
          <div
            className="max-h-[420px] space-y-3 overflow-y-auto rounded-xl border border-[#CBD5E1] bg-[#F5F7FA] p-4"
            aria-live="polite"
          >
            {turns.length === 0 && !assistantLoading && !assistantError && (
              <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-4 text-sm leading-relaxed text-[#486581]">
                Select a suggested question above or ask your own question below to check overdue milestones, waiting submissions, recent updates, or what needs review next.
              </div>
            )}

            {turns.map((turn) => (
              <div
                key={turn.id}
                className={cn(
                  "flex",
                  turn.role === "user" ? "justify-end" : "justify-start"
                )}
              >
                {turn.role === "user" ? (
                  <div className="max-w-[85%] rounded-xl bg-[#102A43] px-4 py-2.5 text-sm leading-relaxed text-white">
                    {turn.text}
                  </div>
                ) : (
                  <div className="w-full space-y-3 rounded-xl border border-[#CBD5E1] bg-white p-4 text-sm leading-relaxed text-[#102A43] shadow-[0_1px_2px_rgba(16,42,67,0.04)]">
                    <p>{turn.text}</p>

                    {turn.payload?.missingInformationNote && (
                      <div className="rounded-lg border border-[#F3CF7A] bg-[#FEF7E0] px-3 py-2 text-sm text-[#78350F]">
                        <strong className="font-semibold">Note:</strong>{" "}
                        {turn.payload.missingInformationNote}
                      </div>
                    )}

                    {turn.payload &&
                      (turn.payload.referencedProjects.length > 0 ||
                        turn.payload.actionLinks.length > 0) && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-2.5">
                          {turn.payload.referencedProjects.map((ref) => (
                            <Link
                              key={ref.projectId}
                              href={ref.href}
                              className="manager-chip inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#102A43] hover:bg-[#EDF2F7]"
                            >
                              {ref.projectName}
                            </Link>
                          ))}
                          {turn.payload.actionLinks.map((act) => (
                            <Link
                              key={act.href}
                              href={act.href}
                              className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[34px] items-center gap-1 rounded-md border-[#99DFD7] bg-[#E6F4F2]/90 px-2.5 py-1 text-xs font-semibold text-[#0B5F59] hover:border-[#0F766E] hover:bg-[#D5EEE9]"
                            >
                              <span>{act.label}</span>
                              <ArrowRight
                                className="manager-arrow-right h-3 w-3"
                                aria-hidden="true"
                              />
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
                            className="manager-chip inline-flex min-h-[32px] items-center rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#334E68] hover:border-[#102A43] hover:text-[#102A43] cursor-pointer"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {assistantLoading && (
              <div className="rounded-xl border border-[#CBD5E1] bg-white px-4 py-3 text-sm font-medium text-[#334E68]">
                Checking your project information...
              </div>
            )}

            {assistantError && (
              <Alert tone="warning" title="We couldn't answer that right now">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{assistantError}</span>
                  {lastFailedQuestion && (
                    <ManagerActionButton
                      size="sm"
                      tone="glass"
                      onClick={() => void submitAssistantQuestion(lastFailedQuestion)}
                    >
                      Try again
                    </ManagerActionButton>
                  )}
                </div>
              </Alert>
            )}
          </div>

          {/* Ask Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitAssistantQuestion(questionInput);
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <label htmlFor="manager-assistant-input" className="sr-only">
              Ask a question about your projects
            </label>
            <input
              id="manager-assistant-input"
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ask about overdue tasks, waiting photo submissions, or project progress..."
              maxLength={400}
              disabled={assistantLoading}
              className="min-h-[44px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-sm text-[#102A43] placeholder:text-[#64748B] focus:border-[#102A43]"
            />
            <ManagerActionButton
              type="submit"
              tone="navy"
              shimmer
              magnetic
              disabled={assistantLoading || questionInput.trim().length < 3}
              loading={assistantLoading}
              loadingLabel="Checking..."
              succeeded={assistantSuccess}
              successLabel="Answered"
              className="min-h-[44px] px-4 text-sm"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Ask Assistant
            </ManagerActionButton>
          </form>

          <p className="text-xs leading-relaxed text-[#486581]">
            Assistant answers use only projects assigned to you and never change project records or approval decisions.
          </p>
        </div>
      )}

      {/* PANEL 3: WEEKLY PROJECT REPORT + PRINTABLE PDF VIEW */}
      {activeTab === "weekly" && (
        <div
          id="panel-intel-weekly"
          role="tabpanel"
          aria-labelledby="tab-intel-weekly"
          className="space-y-4 p-4 sm:p-5"
        >
          {/* Toolbar Row (Hidden when printing) */}
          <div className="manager-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-white p-4">
            <div className="space-y-0.5">
              <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Reporting Period
              </p>
              <p className="text-sm font-semibold text-[#102A43]">
                {weeklySnapshot.periodLabel} · {weeklySnapshot.projectName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ManagerActionButton
                size="sm"
                tone="amber"
                beam={!weeklyData.aiReport}
                shimmer
                magnetic
                loading={weeklyLoading}
                loadingLabel={weeklyData.aiReport ? "Refreshing..." : "Creating Report..."}
                succeeded={weeklySuccess}
                successLabel="Report Ready"
                onClick={() =>
                  void handleGenerateWeeklyReport(Boolean(weeklyData.aiReport))
                }
                disabled={weeklyLoading || weeklySwitching}
                className="min-h-[40px] px-4 text-sm"
              >
                {weeklyData.aiReport ? (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <FileText className="h-4 w-4" aria-hidden="true" />
                )}
                {weeklyData.aiReport
                  ? "Refresh Weekly Report"
                  : "Create Weekly Report"}
              </ManagerActionButton>

              <ManagerActionButton
                size="sm"
                tone="glass"
                onClick={handleDownloadWeeklyPdf}
                className="min-h-[40px] px-3.5 text-sm"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download PDF Report
              </ManagerActionButton>
            </div>
          </div>

          {weeklyError && (
            <Alert tone="warning" title="We couldn't generate the summary">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{weeklyError}</span>
                <ManagerActionButton
                  size="sm"
                  tone="glass"
                  loading={weeklyLoading}
                  loadingLabel="Retrying..."
                  onClick={() => void handleGenerateWeeklyReport(false)}
                >
                  Try again
                </ManagerActionButton>
              </div>
            </Alert>
          )}

          {/* Printable Weekly Report Document */}
          <div className="manager-printable-report space-y-4 rounded-xl border border-[#CBD5E1] bg-white p-5">
            {/* Print-friendly Document Banner */}
            <div className="border-b border-[#E2E8F0] pb-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold tracking-wide text-[#0F766E] uppercase">
                    AuditTrail Weekly Project Report
                  </p>
                  <h3 className="mt-0.5 font-headline text-lg font-bold text-[#102A43]">
                    {weeklySnapshot.projectName}
                    {weeklySnapshot.projectCode
                      ? ` (${weeklySnapshot.projectCode})`
                      : ""}
                  </h3>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-[#486581]">
                    Reporting Period
                  </p>
                  <p className="telemetry text-sm font-semibold text-[#102A43]">
                    {weeklySnapshot.periodLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* Verified Weekly Scorecard */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Done This Week
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#0F766E]">
                  {weeklySnapshot.completedThisWeekCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Total Completed
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {weeklySnapshot.milestonesCompletedTotal}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Pending Milestones
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {weeklySnapshot.pendingMilestonesCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Overdue
                </p>
                <p
                  className={cn(
                    "telemetry mt-1 text-xl font-bold",
                    weeklySnapshot.overdueMilestonesCount > 0
                      ? "text-[#B42318]"
                      : "text-[#102A43]"
                  )}
                >
                  {weeklySnapshot.overdueMilestonesCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Photos This Week
                </p>
                <p className="telemetry mt-1 text-xl font-bold text-[#102A43]">
                  {weeklySnapshot.submissionsReceivedThisWeekCount}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-bold text-[#486581] uppercase">
                  Awaiting Review
                </p>
                <p
                  className={cn(
                    "telemetry mt-1 text-xl font-bold",
                    weeklySnapshot.submissionsAwaitingReviewCount > 0
                      ? "text-[#92400E]"
                      : "text-[#102A43]"
                  )}
                >
                  {weeklySnapshot.submissionsAwaitingReviewCount}
                </p>
              </div>
            </div>

            {weeklyLoading || weeklySwitching ? (
              <div className="space-y-3 py-2" role="status" aria-live="polite">
                <p className="text-sm font-semibold text-[#102A43]">
                  Preparing your weekly report...
                </p>
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#EDF2F7]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#EDF2F7]" />
              </div>
            ) : !weeklySnapshot.hasAnyWeeklyRecords &&
              weeklySnapshot.totalMilestones === 0 ? (
              <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm leading-relaxed text-[#486581]">
                Not enough information is available yet for {weeklySnapshot.periodLabel}. Add milestones and site photos to record weekly progress.
              </div>
            ) : (
              <div className="space-y-4">
                {weeklyData.aiReport ? (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5 lg:col-span-2">
                      <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                        Weekly Executive Summary
                      </p>
                      <p className="text-sm leading-relaxed text-[#334E68]">
                        {weeklyData.aiReport.executive_summary}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                      <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                        Work Completed This Week
                      </p>
                      <p className="text-sm leading-relaxed text-[#334E68]">
                        {weeklyData.aiReport.work_completed_summary}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                      <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                        Pending &amp; Upcoming Milestones
                      </p>
                      <p className="text-sm leading-relaxed text-[#334E68]">
                        {weeklyData.aiReport.pending_and_upcoming_summary}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                      <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                        Evidence Received &amp; Backlog
                      </p>
                      <p className="text-sm leading-relaxed text-[#334E68]">
                        {weeklyData.aiReport.evidence_review_summary}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                      <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
                        Important Project Changes
                      </p>
                      <p className="text-sm leading-relaxed text-[#334E68]">
                        {weeklyData.aiReport.key_changes_summary}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="manager-no-print rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 text-sm leading-relaxed text-[#334E68]">
                    Click <strong className="text-[#102A43]">Create Weekly Report</strong> above to generate a customer-ready written summary for{" "}
                    <strong className="text-[#102A43]">{weeklySnapshot.periodLabel}</strong>, or use{" "}
                    <strong className="text-[#102A43]">Download PDF Report</strong> to print the verified weekly figures right now.
                  </div>
                )}

                {/* Verified Details & Changes */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-lg border border-[#E2E8F0] p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      <ClipboardList className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                      Important Changes This Week
                    </p>
                    {weeklySnapshot.importantChanges.length === 0 ? (
                      <p className="text-sm text-[#486581]">
                        No milestone or weather updates were recorded during this week.
                      </p>
                    ) : (
                      <ul className="list-disc space-y-1 pl-5 text-sm text-[#334E68]">
                        {weeklySnapshot.importantChanges.map((item, idx) => (
                          <li key={`chg-${idx}`}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#E2E8F0] p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#102A43] uppercase">
                      <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                      Issues Requiring Attention
                    </p>
                    {weeklyData.aiReport &&
                    weeklyData.aiReport.attention_items.length > 0 ? (
                      <ul className="space-y-1.5 text-sm text-[#334E68]">
                        {weeklyData.aiReport.attention_items.map((item, idx) => (
                          <li key={`watt-${idx}`}>
                            <strong className="text-[#102A43]">{item.title}:</strong>{" "}
                            {item.reason}
                          </li>
                        ))}
                      </ul>
                    ) : weeklySnapshot.issuesRequiringAttention.length > 0 ? (
                      <ul className="space-y-1.5 text-sm text-[#334E68]">
                        {weeklySnapshot.issuesRequiringAttention.map((item, idx) => (
                          <li key={`wdet-${idx}`}>
                            <strong className="text-[#102A43]">{item.title}:</strong>{" "}
                            {item.detail}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-[#486581]">
                        No overdue milestones or open review warnings right now.
                      </p>
                    )}
                  </div>
                </div>

                {weeklyData.aiReport &&
                  weeklyData.aiReport.recommended_next_steps.length > 0 && (
                    <div className="rounded-lg border border-[#99DFD7] bg-[#E6F4F2]/60 p-4 space-y-1.5">
                      <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                        Recommended Next Steps
                      </p>
                      <ul className="list-disc space-y-1 pl-5 text-sm text-[#102A43]">
                        {weeklyData.aiReport.recommended_next_steps.map((step, idx) => (
                          <li key={`wnext-${idx}`}>{step}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {weeklySnapshot.milestoneSummaryRows.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                    <table className="w-full min-w-[540px] text-left text-sm">
                      <thead className="bg-[#F8FAFC] text-xs font-bold tracking-wide text-[#486581] uppercase">
                        <tr>
                          <th className="px-3.5 py-2.5">Milestone</th>
                          <th className="px-3.5 py-2.5">Project</th>
                          <th className="px-3.5 py-2.5">Due Date</th>
                          <th className="px-3.5 py-2.5">Work Status</th>
                          <th className="px-3.5 py-2.5">Schedule</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] text-[#334E68]">
                        {weeklySnapshot.milestoneSummaryRows.map((row, idx) => (
                          <tr key={`mrow-${idx}`}>
                            <td className="px-3.5 py-2.5 font-medium text-[#102A43]">
                              {row.title}
                            </td>
                            <td className="px-3.5 py-2.5">{row.projectName}</td>
                            <td className="telemetry px-3.5 py-2.5">{row.dueDate}</td>
                            <td className="px-3.5 py-2.5">{row.statusLabel}</td>
                            <td className="px-3.5 py-2.5">{row.deadlineLabel}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <p className="border-t border-[#E2E8F0] pt-3 text-xs leading-relaxed text-[#486581]">
              {weeklySnapshot.completedThisWeekCount > 0 ||
              weeklySnapshot.submissionsReceivedThisWeekCount > 0
                ? `${pluralize(
                    weeklySnapshot.completedThisWeekCount,
                    "milestone"
                  )} completed and ${pluralize(
                    weeklySnapshot.submissionsReceivedThisWeekCount,
                    "submission"
                  )} received during ${weeklySnapshot.periodLabel}. `
                : ""}
              Summary generated from verified AuditTrail project information for Manager review.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
