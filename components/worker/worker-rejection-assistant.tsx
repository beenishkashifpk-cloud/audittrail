"use client";

import * as React from "react";
import Link from "next/link";
import { Camera, CheckCircle2, HelpCircle, RefreshCw } from "lucide-react";
import { Alert, Button } from "@/components/ui";
import type { WorkerRejectionExplanationResponse } from "@/lib/domain/worker-ai";

export interface WorkerRejectionAssistantProps {
  submissionId: string;
  milestoneId: string;
  canRetake: boolean;
}

export function WorkerRejectionAssistant({
  submissionId,
  milestoneId,
  canRetake,
}: WorkerRejectionAssistantProps) {
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [data, setData] =
    React.useState<WorkerRejectionExplanationResponse | null>(null);

  async function loadExplanation() {
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/worker/ai/rejection-explanation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setErrorMsg(
          typeof json?.message === "string"
            ? json.message
            : "Something went wrong. Please try again."
        );
        return;
      }
      setData(json.data as WorkerRejectionExplanationResponse);
    } catch {
      setErrorMsg("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2.5 pt-1">
      {!data && (
        <button
          type="button"
          onClick={() => void loadExplanation()}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] px-3.5 py-2 text-sm font-semibold text-[#102A43] transition-colors hover:border-[#102A43] hover:bg-[#EDF2F7] disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <HelpCircle className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
          )}
          <span>
            {loading ? "Checking manager feedback..." : "Explain what to fix"}
          </span>
        </button>
      )}

      {errorMsg && (
        <Alert tone="warning" title="Smart assistance update">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{errorMsg}</span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void loadExplanation()}
            >
              Try again
            </Button>
          </div>
        </Alert>
      )}

      {data && (
        <div className="space-y-3 rounded-xl border border-[#BCCCDC] bg-[#EEF3F8] p-4 text-sm text-[#102A43]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2">
            <span className="font-headline font-bold text-[#102A43]">
              How to Fix This Submission
            </span>
            <span className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#334E68]">
              Suggested Next Step
            </span>
          </div>

          {!data.hasClearManagerReason ? (
            <div className="rounded-lg border border-[#F4D685] bg-[#FEF7E0] p-3 text-sm font-medium text-[#78350F]">
              {data.fallbackMessage ??
                "Please contact your Manager for clarification before submitting again."}
            </div>
          ) : (
            <div className="space-y-3">
              {data.managerReason && (
                <div className="rounded-lg border border-[#F6C2BE] bg-[#FEECEB] p-3 text-sm">
                  <p className="text-xs font-bold tracking-wide text-[#8A1B12] uppercase">
                    Reason Provided by Manager
                  </p>
                  <p className="mt-1 font-medium text-[#8A1B12]">
                    {data.managerReason}
                  </p>
                </div>
              )}

              {data.explanation && (
                <div className="space-y-2.5 rounded-lg border border-[#CBD5E1] bg-white p-3.5">
                  <p className="text-sm leading-relaxed text-[#102A43]">
                    {data.explanation.manager_reason_summary}
                  </p>

                  {data.explanation.what_needs_improvement.length > 0 && (
                    <div>
                      <p className="text-xs font-bold tracking-wide text-[#486581] uppercase">
                        What Needs Improvement
                      </p>
                      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[#334E68]">
                        {data.explanation.what_needs_improvement.map(
                          (item, idx) => (
                            <li key={`imp-${idx}`}>{item}</li>
                          )
                        )}
                      </ul>
                    </div>
                  )}

                  {data.explanation.before_resubmitting_checklist.length > 0 && (
                    <div>
                      <p className="flex items-center gap-1 text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                        <CheckCircle2
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Check Before Sending Again
                      </p>
                      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[#334E68]">
                        {data.explanation.before_resubmitting_checklist.map(
                          (step, idx) => (
                            <li key={`chk-${idx}`}>{step}</li>
                          )
                        )}
                      </ul>
                    </div>
                  )}

                  <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-sm">
                    <strong className="text-[#102A43]">
                      Suggested Next Step:{" "}
                    </strong>
                    <span className="text-[#334E68]">
                      {data.explanation.recommended_action}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {canRetake && (
            <Link
              href={`/worker/capture?milestoneId=${milestoneId}`}
              className="worker-btn-amber inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              Retake Photo
            </Link>
          )}

          <p className="text-xs leading-relaxed text-[#486581]">
            These tips explain your manager&apos;s feedback. Only your manager can approve or change review decisions.
          </p>
        </div>
      )}
    </div>
  );
}
