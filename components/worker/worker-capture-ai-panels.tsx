"use client";

import * as React from "react";
import {
  Camera,
  CheckCircle2,
  Eye,
  HelpCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Alert, Badge, type BadgeTone } from "@/components/ui";
import { WorkerActionButton } from "./worker-interactive";
import {
  formatWorkerPhotoIssue,
  formatWorkerPhotoQualityLabel,
  formatWorkerVisibilityLabel,
} from "@/lib/domain/ai-ui";
import type {
  WorkerGuidanceResponse,
  WorkerPhotoCheckResult,
} from "@/lib/domain/worker-ai";

function getQualityBadgeTone(
  q: WorkerPhotoCheckResult["photo_quality"]
): BadgeTone {
  if (q === "good") return "verified";
  if (q === "usable") return "warning";
  return "danger";
}

function getVisibilityBadgeTone(
  v: WorkerPhotoCheckResult["work_visibility"]
): BadgeTone {
  if (v === "clear") return "verified";
  if (v === "partly_visible") return "warning";
  return "danger";
}

export function WorkerSubmissionGuidancePanel({
  milestoneId,
  initialGuidance,
  onGuidanceLoaded,
}: {
  milestoneId: string;
  initialGuidance?: WorkerGuidanceResponse | null;
  onGuidanceLoaded?: (milestoneId: string, data: WorkerGuidanceResponse) => void;
}) {
  const [open, setOpen] = React.useState(Boolean(initialGuidance));
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [guidance, setGuidance] =
    React.useState<WorkerGuidanceResponse | null>(initialGuidance ?? null);

  async function loadGuidance() {
    if (loading) return;
    setOpen(true);
    if (guidance && guidance.milestoneId === milestoneId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/worker/ai/submission-guidance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ milestoneId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setErrorMsg(
          typeof json?.message === "string"
            ? json.message
            : "Smart assistance is temporarily unavailable."
        );
        return;
      }
      const next = json.data as WorkerGuidanceResponse;
      setGuidance(next);
      onGuidanceLoaded?.(milestoneId, next);
    } catch {
      setErrorMsg("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2 pt-0.5">
      <button
        type="button"
        onClick={() => {
          if (open && guidance) {
            setOpen(false);
          } else {
            void loadGuidance();
          }
        }}
        className="worker-btn-glass backdrop-blur-[8px] inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold text-[#102A43] cursor-pointer"
      >
        {loading ? (
          <RefreshCw
            className="h-4 w-4 animate-spin text-[#0F766E]"
            aria-hidden="true"
          />
        ) : (
          <HelpCircle className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
        )}
        <span>
          {open && guidance ? "Hide Photo Tips" : "What should I show?"}
        </span>
      </button>

      {open && loading && (
        <div className="rounded-xl border border-[#BCCCDC] bg-[#EEF3F8] p-3.5 text-sm font-medium text-[#334E68]">
          Checking task details...
        </div>
      )}

      {open && errorMsg && (
        <Alert tone="info" title="Smart assistance update">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{errorMsg}</span>
            <WorkerActionButton
              tone="glass"
              size="sm"
              loading={loading}
              loadingLabel="Retrying..."
              onClick={() => void loadGuidance()}
            >
              Try again
            </WorkerActionButton>
          </div>
        </Alert>
      )}

      {open && guidance && !loading && (
        <div className="space-y-3 rounded-xl border border-[#BCCCDC] bg-[#EEF3F8] p-4 text-sm text-[#102A43]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2">
            <span className="font-headline font-bold text-[#102A43]">
              Submission Tips
            </span>
            <span className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#334E68]">
              Suggested guidance
            </span>
          </div>

          <div className="space-y-2.5 rounded-lg border border-[#CBD5E1] bg-white p-3.5">
            <p className="leading-relaxed text-[#102A43]">
              {guidance.guidance.what_to_submit}
            </p>

            {guidance.guidance.missing_information_note && (
              <div className="rounded-lg border border-[#F4D685] bg-[#FEF7E0] px-3 py-2 text-sm text-[#78350F]">
                {guidance.guidance.missing_information_note}
              </div>
            )}

            {guidance.guidance.what_photo_should_show.length > 0 && (
              <div>
                <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                  What Your Photo Should Show
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[#334E68]">
                  {guidance.guidance.what_photo_should_show.map((item, idx) => (
                    <li key={`show-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {guidance.guidance.what_to_include.length > 0 && (
              <div>
                <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                  What to Include
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[#334E68]">
                  {guidance.guidance.what_to_include.map((item, idx) => (
                    <li key={`inc-${idx}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkerPreSubmitPhotoCheckPanel({
  checking,
  checkSucceeded = false,
  result,
  errorMessage,
  onRunCheck,
  onRetake,
}: {
  checking: boolean;
  checkSucceeded?: boolean;
  result: WorkerPhotoCheckResult | null;
  errorMessage: string | null;
  onRunCheck: () => void;
  onRetake: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-[#BCCCDC] bg-[#EEF3F8] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="flex items-center gap-1.5 font-headline text-sm font-bold text-[#102A43]">
            <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
            Photo Check
          </h4>
          <p className="text-xs text-[#486581]">
            Optional check before sending. Never blocks your upload.
          </p>
        </div>

        <WorkerActionButton
          tone="navy"
          size="md"
          beam={!result}
          shimmer
          loading={checking}
          loadingLabel="Checking your photo..."
          succeeded={checkSucceeded}
          successLabel="Photo Checked"
          onClick={onRunCheck}
          className="shrink-0"
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>{result ? "Check Again" : "Check Photo Quality"}</span>
        </WorkerActionButton>
      </div>

      {checking && (
        <p className="rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm font-medium text-[#334E68]">
          Checking your photo...
        </p>
      )}

      {errorMessage && !checking && (
        <Alert tone="info" title="Photo check unavailable">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{errorMessage}</span>
            <WorkerActionButton tone="glass" size="sm" onClick={onRunCheck}>
              Try again
            </WorkerActionButton>
          </div>
        </Alert>
      )}

      {result && !checking && (
        <div className="space-y-3 rounded-lg border border-[#CBD5E1] bg-white p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Photo Quality
              </span>
              <Badge tone={getQualityBadgeTone(result.photo_quality)}>
                {formatWorkerPhotoQualityLabel(result.photo_quality)}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                Work Visibility
              </span>
              <Badge tone={getVisibilityBadgeTone(result.work_visibility)}>
                <Eye className="h-3 w-3" aria-hidden="true" />
                {formatWorkerVisibilityLabel(result.work_visibility)}
              </Badge>
            </div>
          </div>

          <p className="leading-relaxed text-[#102A43]">{result.summary}</p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="flex items-center gap-1 text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                What Looks Good
              </p>
              {result.what_looks_good.length === 0 ? (
                <p className="mt-1 text-sm text-[#486581]">
                  No clear details noted yet.
                </p>
              ) : (
                <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-[#334E68]">
                  {result.what_looks_good.map((item, idx) => (
                    <li key={`good-${idx}`}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-xs font-bold tracking-wide text-[#78350F] uppercase">
                What Could Be Improved
              </p>
              {result.what_could_be_improved.length === 0 ? (
                <p className="mt-1 text-sm text-[#486581]">
                  Your photo is ready for review.
                </p>
              ) : (
                <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-[#334E68]">
                  {result.what_could_be_improved.map((item, idx) => (
                    <li key={`imp-${idx}`}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {result.quality_issues.length > 0 &&
            !(
              result.quality_issues.length === 1 &&
              result.quality_issues[0] === "none"
            ) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {result.quality_issues
                  .filter((i) => i !== "none")
                  .map((issue) => (
                    <Badge key={issue} tone="warning">
                      {formatWorkerPhotoIssue(issue)}
                    </Badge>
                  ))}
              </div>
            )}

          <div className="rounded-lg border border-[#B2DFD9] bg-[#E6F4F2]/60 p-3 text-sm">
            <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
              Suggested Next Step
            </p>
            <p className="mt-1 font-medium text-[#102A43]">
              {result.suggested_next_step}
            </p>
          </div>

          {(result.photo_quality === "poor" ||
            result.work_visibility === "not_visible" ||
            result.work_visibility === "unclear") && (
            <button
              type="button"
              onClick={onRetake}
              className="worker-btn-glass backdrop-blur-[8px] inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-[#102A43] cursor-pointer"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              Retake Photo
            </button>
          )}

          <p className="text-xs leading-relaxed text-[#486581]">
            Photo Check gives suggestions only. It does not confirm location, completion, or manager approval. You can still submit your photo.
          </p>
        </div>
      )}
    </div>
  );
}
