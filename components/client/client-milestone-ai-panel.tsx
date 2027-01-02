"use client";

import * as React from "react";
import {
  CheckCircle2,
  Clock,
  HelpCircle,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Alert, Badge, Button } from "@/components/ui";
import type { ClientMilestoneUpdateResponse } from "@/lib/domain/client-ai";

export interface ClientMilestoneAiCardProps {
  milestoneTitle: string;
  loading: boolean;
  errorMsg: string | null;
  data: ClientMilestoneUpdateResponse | null;
  onRetry: () => void;
  onRefresh: () => void;
  onAskAssistant?: (question: string) => void;
}

export function ClientMilestoneAiCard({
  milestoneTitle,
  loading,
  errorMsg,
  data,
  onRetry,
  onRefresh,
  onAskAssistant,
}: ClientMilestoneAiCardProps) {
  return (
    <div className="space-y-3 rounded-xl border border-[#D9E2EC] bg-[#F8FAFC] p-4 text-sm text-[#102A43]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9E2EC] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
          <span className="font-headline text-sm font-bold text-[#102A43]">
            AI Milestone Update
          </span>
          <Badge tone="info">AI Explanation</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data && !loading && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#334E68] hover:border-[#102A43] hover:text-[#102A43] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
          )}
          {onAskAssistant && (
            <button
              type="button"
              onClick={() =>
                onAskAssistant(
                  `Can you explain what is happening with milestone "${milestoneTitle}"?`
                )
              }
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0F766E]/30 bg-[#E6F4F2] px-2.5 py-1 text-xs font-semibold text-[#0B5F59] hover:border-[#0F766E] cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              Ask Assistant
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="space-y-2 py-1" role="status" aria-live="polite">
          <p className="text-sm font-medium text-[#334E68]">
            Preparing a clear milestone update...
          </p>
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#E2E8F0]" />
          <div className="h-3.5 w-full animate-pulse rounded bg-[#E2E8F0]" />
        </div>
      )}

      {!loading && errorMsg && (
        <Alert tone="warning" title="Update unavailable right now">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{errorMsg}</span>
            <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </Alert>
      )}

      {!loading && data && !data.available && (
        <div className="rounded-lg border border-[#D9E2EC] bg-white p-3.5 text-sm leading-relaxed text-[#334E68]">
          {data.unavailableReason ??
            "AI milestone explanations are temporarily unavailable. Confirmed milestone details remain visible in the timeline."}
        </div>
      )}

      {!loading && data?.available && data.aiUpdate && (
        <div className="space-y-3 rounded-lg border border-[#D9E2EC] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            {data.milestone.status === "approved" ? (
              <Badge tone="verified">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Officially Approved
              </Badge>
            ) : (
              <Badge tone="warning">
                <Clock className="h-3 w-3" aria-hidden="true" />
                In progress (not yet approved)
              </Badge>
            )}
            <span className="text-xs text-[#52677D]">
              Target date:{" "}
              <span className="telemetry font-semibold text-[#102A43]">
                {data.milestone.dueDate}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                What This Milestone Involves
              </p>
              <p className="text-sm leading-relaxed text-[#102A43]">
                {data.aiUpdate.what_milestone_involves}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                Current Status
              </p>
              <p className="text-sm leading-relaxed text-[#102A43]">
                {data.aiUpdate.current_status_explanation}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                Completed So Far
              </p>
              <p className="text-sm leading-relaxed text-[#334E68]">
                {data.aiUpdate.what_is_completed}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                What Remains
              </p>
              <p className="text-sm leading-relaxed text-[#334E68]">
                {data.aiUpdate.what_remains}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-3 md:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#52677D] uppercase">
                Schedule &amp; Changes
              </p>
              <p className="text-sm leading-relaxed text-[#334E68]">
                {data.aiUpdate.delay_or_change_note}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold tracking-wide text-[#0B5F59] uppercase">
                Next Expected Step
              </p>
              <p className="text-sm font-medium leading-relaxed text-[#102A43]">
                {data.aiUpdate.next_expected_step}
              </p>
            </div>
          </div>

          {data.aiUpdate.missing_information_note && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F4D685] bg-[#FEF7E0] p-3 text-sm text-[#78350F]">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{data.aiUpdate.missing_information_note}</span>
            </div>
          )}
        </div>
      )}

      <p className="text-xs leading-relaxed text-[#52677D]">
        AI explanation based on confirmed client milestone records. Official status changes only after Project Manager approval.
      </p>
    </div>
  );
}
