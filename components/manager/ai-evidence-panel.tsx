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
import { Alert, Badge, Button, LocalDateTime, type BadgeTone } from "@/components/ui";
import {
  AI_LIMITATIONS_NOTE,
  formatAiErrorMessage,
  formatAiIssueLabel,
  formatAiMatchLabel,
  formatAiQualityLabel,
  type AiEvidenceSummary,
  type AiMilestoneMatch,
} from "@/lib/domain/ai-evidence";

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
            : "AI visual inspection could not be completed right now."
        );
        return;
      }

      setNoticeMsg(
        json.replayed
          ? "Loaded the saved AI inspection for this exact photo and milestone (0 extra Neurons used)."
          : "AI visual inspection completed and saved. Review alongside GPS and duplicate checks."
      );
    } catch {
      setErrorMsg(
        "Connection error while running AI inspection. Your submission and review controls remain available."
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-1.5 font-headline text-sm font-semibold text-ink">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
              AI Visual Inspection
            </h3>
            <Badge tone="info">Decision Support Only</Badge>
          </div>
          <p className="text-xs text-ink-secondary">
            Compares visible work in this photo against the milestone requirements.
          </p>
        </div>

        {summary && (
          <span className="telemetry text-xs text-ink-muted">
            {summary.dailyRemaining}/{summary.dailyLimit} left today
          </span>
        )}
      </div>

      {/* Inline status banners */}
      {errorMsg && (
        <Alert tone="warning" title="AI inspection unavailable">
          {errorMsg}
        </Alert>
      )}
      {noticeMsg && !errorMsg && (
        <Alert tone="info" title="AI inspection updated">
          {noticeMsg}
        </Alert>
      )}

      {/* Environment unavailable / disabled notice */}
      {summary?.unavailableReason && !completedResult && (
        <Alert tone="info" title="AI inspection not active">
          {summary.unavailableReason}
        </Alert>
      )}

      {/* Prior non-completed status (e.g. failed or quota_limited) */}
      {current && current.status !== "completed" && !isProcessing && (
        <Alert
          tone={current.status === "quota_limited" ? "warning" : "danger"}
          title={
            current.status === "quota_limited"
              ? "Free daily AI quota reached"
              : current.status === "queued"
              ? "Inspection queued"
              : "Last AI inspection failed"
          }
        >
          {current.status === "queued"
            ? "This photo has not been analyzed yet. Click below to run AI inspection."
            : formatAiErrorMessage(current.errorCode)}
        </Alert>
      )}

      {/* Completed AI findings */}
      {completedResult && current && (
        <div className="space-y-3 rounded-lg border border-slate-200/80 bg-canvas p-3.5 text-xs">
          {/* Match + Quality header strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone={getMatchTone(completedResult.milestone_match)}>
              <MatchIcon match={completedResult.milestone_match} />
              {formatAiMatchLabel(completedResult.milestone_match)}
            </Badge>
            <Badge tone={getQualityTone(completedResult.image_quality)}>
              <Camera className="h-3 w-3" aria-hidden="true" />
              Image: {formatAiQualityLabel(completedResult.image_quality)}
            </Badge>
          </div>

          {completedResult.prompt_injection_suspected && (
            <Alert tone="danger" title="Suspicious text detected inside photo">
              The photo appeared to contain text attempting to influence the AI
              assessment. The model was instructed to ignore it — inspect this
              image carefully yourself.
            </Alert>
          )}

          {/* Scene + Explanation */}
          <div className="space-y-1">
            <p className="font-semibold text-ink">
              Visible scene:{" "}
              <span className="font-normal text-ink-secondary">
                {completedResult.observed_scene_type}
              </span>
            </p>
            <p className="leading-relaxed text-ink">
              {completedResult.explanation}
            </p>
          </div>

          {/* Observed vs Unverified */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-md border border-slate-200/80 bg-surface p-2.5">
              <p className="mb-1 flex items-center gap-1 font-semibold text-[#0F766E]">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Observed in Photo
              </p>
              {completedResult.observed_elements.length === 0 ? (
                <p className="text-ink-muted">No milestone elements clearly visible.</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-4 text-ink-secondary">
                  {completedResult.observed_elements.map((item, idx) => (
                    <li key={`obs-${idx}`}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-md border border-slate-200/80 bg-surface p-2.5">
              <p className="mb-1 flex items-center gap-1 font-semibold text-ink">
                <ShieldAlert className="h-3 w-3 text-[#F4B740]" aria-hidden="true" />
                Not Verified / Unclear
              </p>
              {completedResult.unverified_elements.length === 0 ? (
                <p className="text-ink-muted">No missing items noted.</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-4 text-ink-secondary">
                  {completedResult.unverified_elements.map((item, idx) => (
                    <li key={`unv-${idx}`}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Image quality issue chips */}
          {completedResult.image_quality_issues.length > 0 &&
            !(
              completedResult.image_quality_issues.length === 1 &&
              completedResult.image_quality_issues[0] === "none"
            ) && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-ink-secondary">Quality flags:</span>
                {completedResult.image_quality_issues
                  .filter((i) => i !== "none")
                  .map((issue) => (
                    <Badge key={issue} tone="warning">
                      {formatAiIssueLabel(issue)}
                    </Badge>
                  ))}
              </div>
            )}

          {/* Evidence gaps & recommended follow-up */}
          {(completedResult.evidence_gaps.length > 0 ||
            (completedResult.additional_evidence_recommended &&
              completedResult.recommended_photo)) && (
            <div className="space-y-1 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 text-[var(--status-warning-ink)]">
              <p className="font-semibold">Evidence Gaps &amp; Suggested Photo</p>
              {completedResult.evidence_gaps.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4">
                  {completedResult.evidence_gaps.map((gap, idx) => (
                    <li key={`gap-${idx}`}>{gap}</li>
                  ))}
                </ul>
              )}
              {completedResult.additional_evidence_recommended &&
                completedResult.recommended_photo && (
                  <p className="pt-0.5">
                    <strong>Suggested retake:</strong>{" "}
                    {completedResult.recommended_photo}
                  </p>
                )}
            </div>
          )}
        </div>
      )}

      {/* Action Button (NEVER approves or rejects!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant={completedResult ? "secondary" : "primary"}
          loading={isProcessing}
          disabled={!canTrigger}
          onClick={() => void runInspection(Boolean(completedResult))}
        >
          {completedResult ? (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {isProcessing
            ? "Analyzing Photo..."
            : completedResult
            ? "Re-run AI Inspection"
            : "Run AI Inspection"}
        </Button>

        {summary && summary.dailyRemaining === 0 && summary.enabled && (
          <span className="text-xs font-medium text-[var(--status-warning-ink)]">
            Daily cap reached — resets 00:00 UTC
          </span>
        )}
      </div>

      {/* Collapsible Run Metadata & History */}
      {summary && summary.history.length > 0 && (
        <details className="rounded-lg border border-slate-200/80 bg-canvas px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-ink-secondary hover:text-ink">
            AI Technical Details &amp; History ({summary.history.length})
          </summary>
          <div className="mt-2 space-y-2 border-t border-slate-200/80 pt-2">
            {current && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Model</span>
                  <span className="telemetry text-right text-ink">
                    {current.modelId}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Prompt Version</span>
                  <span className="telemetry text-right text-ink">
                    {current.promptVersion}
                  </span>
                </div>
                {current.latencyMs !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Latency</span>
                    <span className="telemetry text-right text-ink">
                      {(current.latencyMs / 1000).toFixed(2)}s
                    </span>
                  </div>
                )}
                {(current.measuredNeurons !== null ||
                  current.estimatedNeurons !== null) && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">
                      {current.measuredNeurons !== null
                        ? "Neurons (measured)"
                        : "Neurons (est.)"}
                    </span>
                    <span className="telemetry text-right text-ink">
                      {(
                        current.measuredNeurons ??
                        current.estimatedNeurons ??
                        0
                      ).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <ul className="space-y-1 border-t border-slate-200/80 pt-2">
              {summary.history.map((run) => (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-ink-secondary"
                >
                  <span className="telemetry inline-flex items-center gap-1.5">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    Run #{run.runNumber} · {run.status}
                    {run.result ? ` (${formatAiMatchLabel(run.result.milestone_match)})` : ""}
                  </span>
                  <LocalDateTime
                    iso={run.createdAt}
                    variant="dateTime"
                    className="telemetry text-ink-muted"
                  />
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}

      {/* Server-authored independence disclaimer (always visible) */}
      <p className="border-t border-border pt-2.5 text-xs leading-relaxed text-ink-muted">
        {summary?.limitationsNote ?? AI_LIMITATIONS_NOTE}
      </p>
    </div>
  );
}
