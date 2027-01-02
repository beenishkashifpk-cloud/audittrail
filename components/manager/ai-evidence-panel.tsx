"use client";

import * as React from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Alert, Badge, LocalDateTime, type BadgeTone } from "@/components/ui";
import {
  ManagerActionButton,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import {
  formatAiErrorMessage,
  formatAiIssueLabel,
  formatAiMatchLabel,
  formatAiQualityLabel,
  type AiAnalysisStatus,
  type AiMilestoneMatch,
} from "@/lib/domain/ai-ui";
import type { AiEvidenceSummary } from "@/lib/domain/ai-evidence";

export interface AiEvidencePanelProps {
  submissionId: string;
  initialSummary?: AiEvidenceSummary;
  onSummaryChange?: (summary: AiEvidenceSummary) => void;
}

function getMatchTone(match: AiMilestoneMatch): BadgeTone {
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

function MatchIcon({ match }: { match: AiMilestoneMatch }) {
  switch (match) {
    case "match":
      return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case "partial_match":
      return <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />;
    case "mismatch":
      return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />;
    case "uncertain":
    default:
      return <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function getQualityTone(quality: "good" | "usable" | "poor"): BadgeTone {
  if (quality === "good") return "verified";
  if (quality === "usable") return "warning";
  return "danger";
}

function formatHistoryOutcome(
  status: AiAnalysisStatus,
  match: AiMilestoneMatch | undefined
): string {
  if (status === "completed" && match) {
    return formatAiMatchLabel(match);
  }
  switch (status) {
    case "completed":
      return "Completed";
    case "processing":
    case "queued":
      return "In progress";
    case "quota_limited":
      return "Usage limit reached";
    case "failed":
    default:
      return "Could not complete";
  }
}

export function AiEvidencePanel({
  submissionId,
  initialSummary,
  onSummaryChange,
}: AiEvidencePanelProps) {
  const [localState, setLocalState] = React.useState<{
    submissionId: string;
    summary: AiEvidenceSummary;
  } | null>(null);
  const [running, setRunning] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = React.useState<string | null>(null);
  const { succeeded: checkSucceeded, markSuccess: markCheckSucceeded } =
    useTransientSuccess();

  const summary =
    localState && localState.submissionId === submissionId
      ? localState.summary
      : initialSummary ?? null;

  const current = summary?.current ?? null;
  const completedResult =
    current?.status === "completed" ? current.result : null;
  const isProcessing = running || current?.status === "processing";
  const canTrigger =
    Boolean(summary?.enabled && summary?.configured) &&
    !isProcessing &&
    (summary?.dailyRemaining ?? 0) > 0;

  async function runInspection(forceRerun: boolean) {
    if (running) return;
    setRunning(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      const res = await fetch(
        `/api/manager/reviews/${submissionId}/ai-analysis`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ forceRerun }),
        }
      );

      const json = await res.json().catch(() => null);
      const nextSummary =
        (json?.data?.aiEvidence as AiEvidenceSummary | undefined) ??
        (json?.details?.aiEvidence as AiEvidenceSummary | undefined);

      if (nextSummary) {
        setLocalState({ submissionId, summary: nextSummary });
        onSummaryChange?.(nextSummary);
      }

      if (!res.ok || !json?.ok) {
        setErrorMsg(
          typeof json?.message === "string"
            ? json.message
            : "We couldn't complete the photo check right now. Review manually or try again."
        );
        return;
      }

      markCheckSucceeded();
      setNoticeMsg(
        json.replayed
          ? "Loaded the saved observation for this submitted photo."
          : "Photo check saved. Review these suggested observations alongside location and repeat-photo checks."
      );
    } catch {
      setErrorMsg(
        "Something went wrong. Please try again. Your submission and review controls remain available."
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="manager-ai-card space-y-3.5 p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex items-center gap-1.5 font-headline text-sm font-semibold text-ink">
            <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
            AI photo check
          </h3>
          <Badge tone="info">Advice only</Badge>
        </div>

        {summary && (
          <span className="telemetry text-xs font-medium text-ink-muted">
            {summary.dailyRemaining}/{summary.dailyLimit} checks remaining today
          </span>
        )}
      </div>

      {/* Inline status banners */}
      {errorMsg && (
        <Alert tone="warning" title="Smart assistance update">
          {errorMsg}
        </Alert>
      )}
      {noticeMsg && !errorMsg && (
        <Alert tone="info" title="Observation updated">
          {noticeMsg}
        </Alert>
      )}

      {/* Environment unavailable / disabled notice */}
      {summary?.unavailableReason && !completedResult && (
        <Alert tone="info" title="Smart assistance is temporarily unavailable">
          {summary.unavailableReason}
        </Alert>
      )}

      {/* Prior non-completed status (e.g. failed or quota_limited) */}
      {current && current.status !== "completed" && !isProcessing && (
        <Alert
          tone={current.status === "quota_limited" ? "warning" : "danger"}
          title={
            current.status === "quota_limited"
              ? "Smart assistance usage limit reached"
              : current.status === "queued"
              ? "Photo check ready"
              : "Previous check could not be completed"
          }
        >
          {current.status === "queued"
            ? "This photo has not been reviewed by smart assistance yet. Click Check photo below for suggested observations."
            : formatAiErrorMessage(current.errorCode)}
        </Alert>
      )}

      {/* Completed customer-friendly findings */}
      {completedResult && current && (
        <div className="space-y-3 rounded-lg border border-slate-200/80 bg-white p-4 text-sm">
          {/* Customer-friendly header labels: Photo Summary + Image Quality */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Photo Summary
              </span>
              <Badge tone={getMatchTone(completedResult.milestone_match)}>
                <MatchIcon match={completedResult.milestone_match} />
                {formatAiMatchLabel(completedResult.milestone_match)}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#486581]">
                Image Quality:
              </span>
              <Badge tone={getQualityTone(completedResult.image_quality)}>
                <Camera className="h-3 w-3" aria-hidden="true" />
                {formatAiQualityLabel(completedResult.image_quality)}
              </Badge>
            </div>
          </div>

          {completedResult.prompt_injection_suspected && (
            <Alert tone="danger" title="Check this photo carefully">
              Text inside this image may be trying to mislead automated checks. Review the photo yourself before making a decision.
            </Alert>
          )}

          <p className="text-sm leading-relaxed text-[#102A43]">
            {completedResult.explanation}
          </p>

          <p className="text-xs font-medium text-[#486581]">
            Suggested observation only — verify directly against the milestone requirements before deciding.
          </p>

          {/* Suggested Next Step */}
          <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm">
            <p className="text-xs font-bold tracking-wide text-[#102A43] uppercase">
              Suggested Next Step
            </p>
            <p className="mt-1 text-sm leading-relaxed text-[#334E68]">
              {completedResult.additional_evidence_recommended &&
              completedResult.recommended_photo
                ? completedResult.recommended_photo
                : completedResult.milestone_match === "match"
                ? "Review the site location and repeat-photo checks, then record your decision."
                : "Inspect the photo details carefully and ask for a clearer retake if required work is hard to confirm."}
            </p>
          </div>

          {/* Expandable Work Visibility + Items to Review */}
          <details className="rounded-md border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm">
            <summary className="cursor-pointer font-semibold text-[#0F766E] hover:underline">
              Show details
            </summary>
            <div className="mt-3 space-y-3 border-t border-slate-200/80 pt-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-slate-200/80 bg-white p-3">
                  <p className="mb-1 text-xs font-bold tracking-wide text-[#0F766E] uppercase">
                    Work Visibility
                  </p>
                  <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-[#334E68]">
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    AI can see
                  </p>
                  {completedResult.observed_elements.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No specific work items clearly visible.
                    </p>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4 text-sm text-[#334E68]">
                      {completedResult.observed_elements.map((item, idx) => (
                        <li key={`obs-${idx}`}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-md border border-slate-200/80 bg-white p-3">
                  <p className="mb-1 text-xs font-bold tracking-wide text-[#78350F] uppercase">
                    Items to Review
                  </p>
                  <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-[#334E68]">
                    <ShieldAlert
                      className="h-3.5 w-3.5 text-[#F4B740]"
                      aria-hidden="true"
                    />
                    AI can&apos;t confirm
                  </p>
                  {completedResult.unverified_elements.length === 0 &&
                  completedResult.evidence_gaps.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No extra gaps noted, though final review stays with you.
                    </p>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4 text-sm text-[#334E68]">
                      {completedResult.unverified_elements.map((item, idx) => (
                        <li key={`unv-${idx}`}>{item}</li>
                      ))}
                      {completedResult.evidence_gaps.map((gap, idx) => (
                        <li key={`gap-${idx}`}>{gap}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {completedResult.image_quality_issues.length > 0 &&
                !(
                  completedResult.image_quality_issues.length === 1 &&
                  completedResult.image_quality_issues[0] === "none"
                ) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#334E68]">
                      Image clarity notes:
                    </span>
                    {completedResult.image_quality_issues
                      .filter((i) => i !== "none")
                      .map((issue) => (
                        <Badge key={issue} tone="warning">
                          {formatAiIssueLabel(issue)}
                        </Badge>
                      ))}
                  </div>
                )}
            </div>
          </details>
        </div>
      )}

      {/* Action Button (NEVER approves or rejects!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <ManagerActionButton
          size="sm"
          tone={completedResult ? "glass" : "amber"}
          beam={!completedResult}
          shimmer
          magnetic={!completedResult}
          loading={isProcessing}
          loadingLabel="Reviewing the submitted photo..."
          succeeded={checkSucceeded}
          successLabel="Check Complete"
          disabled={!canTrigger}
          onClick={() => void runInspection(Boolean(completedResult))}
        >
          {completedResult ? (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{completedResult ? "Check again" : "Check photo"}</span>
        </ManagerActionButton>

        {summary && summary.dailyRemaining === 0 && summary.enabled && (
          <span className="text-xs font-medium text-[var(--status-warning-ink)]">
            Smart assistance has reached its current usage limit. Review the photo yourself.
          </span>
        )}
      </div>

      {/* Customer-friendly Check History (no model IDs, prompt versions, or token/Neuron telemetry) */}
      {summary && summary.history.length > 0 && (
        <details className="rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-[#334E68] hover:text-[#102A43]">
            Previous photo checks ({summary.history.length})
          </summary>
          <ul className="mt-2 space-y-1.5 border-t border-slate-200/80 pt-2">
            {summary.history.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-2 text-[#334E68]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Clock className="h-3 w-3 text-[#486581]" aria-hidden="true" />
                  Check #{run.runNumber} ·{" "}
                  {formatHistoryOutcome(run.status, run.result?.milestone_match)}
                </span>
                <LocalDateTime
                  iso={run.createdAt}
                  variant="dateTime"
                  className="telemetry text-[#486581]"
                />
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Concise independence disclaimer (always visible) */}
      <p className="border-t border-border pt-2.5 text-xs leading-relaxed text-[#486581]">
        Suggested observations only highlight what appears visible. Location, originality, and final work approval are always confirmed by you. You decide.
      </p>
    </div>
  );
}
