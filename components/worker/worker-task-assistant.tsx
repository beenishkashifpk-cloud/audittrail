"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { Alert } from "@/components/ui";
import {
  WorkerActionButton,
  useWorkerActionSuccess,
} from "./worker-interactive";
import { WORKER_ASSISTANT_STARTER_QUESTIONS } from "@/lib/domain/ai-ui";
import type { WorkerAssistantResponsePayload } from "@/lib/domain/worker-ai";
import { cn } from "@/lib/utils/cn";

interface WorkerTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  payload?: WorkerAssistantResponsePayload;
}

export interface WorkerTaskAssistantProps {
  hasAssignedTasks: boolean;
}

export function WorkerTaskAssistant({
  hasAssignedTasks,
}: WorkerTaskAssistantProps) {
  const turnSeqRef = React.useRef(0);
  const [question, setQuestion] = React.useState("");
  const [turns, setTurns] = React.useState<WorkerTurn[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [failedQuestion, setFailedQuestion] = React.useState<string | null>(
    null
  );
  const {
    succeeded: assistantSucceeded,
    markSuccess: markAssistantSuccess,
    resetSuccess: resetAssistantSuccess,
  } = useWorkerActionSuccess();

  async function submitQuestion(rawQuestion: string) {
    const clean = rawQuestion.trim();
    if (clean.length < 3 || loading) return;

    const history = turns.slice(-4).map((t) => ({
      role: t.role,
      text: t.text,
    }));

    turnSeqRef.current += 1;
    const userId = `wu-${turnSeqRef.current}`;
    setTurns((prev) => [...prev, { id: userId, role: "user", text: clean }]);
    setQuestion("");
    setErrorMsg(null);
    setFailedQuestion(null);
    resetAssistantSuccess();
    setLoading(true);

    try {
      const res = await fetch("/api/worker/ai/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean,
          history,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setErrorMsg(
          typeof json?.message === "string"
            ? json.message
            : "Something went wrong. Please try again."
        );
        setFailedQuestion(clean);
        return;
      }

      const payload = json.data as WorkerAssistantResponsePayload;
      turnSeqRef.current += 1;
      const assistantId = `wa-${turnSeqRef.current}`;
      setTurns((prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant",
          text: payload.answer,
          payload,
        },
      ]);
      markAssistantSuccess();
    } catch {
      setErrorMsg("Something went wrong. Please try again.");
      setFailedQuestion(clean);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      aria-labelledby="heading-worker-assistant"
      className="worker-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#102A43] px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#F4B740]" aria-hidden="true" />
          <h2
            id="heading-worker-assistant"
            className="font-headline text-base font-bold"
          >
            Work Assistant
          </h2>
        </div>
        {turns.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setTurns([]);
              setErrorMsg(null);
              setFailedQuestion(null);
              resetAssistantSuccess();
            }}
            className="worker-btn-glass-dark backdrop-blur-[8px] inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>
        ) : (
          <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-[#F8FAFC]">
            Task helper
          </span>
        )}
      </div>

      <div className="space-y-3.5 p-4">
        <p className="text-sm leading-relaxed text-[#334E68]">
          {hasAssignedTasks
            ? "Ask a question about your assigned tasks, required photos, or retake feedback."
            : "Once your manager assigns you tasks, you can ask what work is next or how to take each photo."}
        </p>

        {/* Quick Tap Starter Questions (44px+ mobile-friendly buttons) */}
        <div className="flex flex-wrap gap-2">
          {WORKER_ASSISTANT_STARTER_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => void submitQuestion(q)}
              className="worker-chip inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#D9E2EC] bg-[#F5F7FA] px-3.5 py-1.5 text-left text-sm font-medium text-[#102A43] hover:border-[#0F766E] hover:bg-[#E6F4F2]/70 disabled:opacity-50 cursor-pointer"
            >
              <MessageSquare
                className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                aria-hidden="true"
              />
              <span>{q}</span>
            </button>
          ))}
        </div>

        {/* Conversation Output */}
        {(turns.length > 0 || loading || errorMsg) && (
          <div
            className="max-h-[360px] space-y-2.5 overflow-y-auto rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] p-3"
            aria-live="polite"
          >
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={cn(
                  "flex",
                  turn.role === "user" ? "justify-end" : "justify-start"
                )}
              >
                {turn.role === "user" ? (
                  <div className="max-w-[85%] rounded-xl bg-[#102A43] px-3.5 py-2 text-sm leading-relaxed text-white">
                    {turn.text}
                  </div>
                ) : (
                  <div className="w-full space-y-2.5 rounded-xl border border-[#D9E2EC] bg-white p-3.5 text-sm leading-relaxed text-[#102A43]">
                    <p>{turn.text}</p>

                    {turn.payload?.missingInformationNote && (
                      <div className="rounded-lg border border-[#F4D685] bg-[#FEF7E0] px-3 py-2 text-sm text-[#78350F]">
                        {turn.payload.missingInformationNote}
                      </div>
                    )}

                    {turn.payload && turn.payload.actionLinks.length > 0 && (
                      <div className="flex flex-wrap gap-2 border-t border-slate-200/80 pt-2">
                        {turn.payload.actionLinks.map((act) => (
                          <Link
                            key={act.href}
                            href={act.href}
                            className="worker-btn-teal-soft inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm"
                          >
                            <span>{act.label}</span>
                            <ArrowRight
                              className="worker-arrow-right h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </Link>
                        ))}
                      </div>
                    )}

                    {turn.payload && turn.payload.followUpQuestions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2">
                        {turn.payload.followUpQuestions.map((fq) => (
                          <button
                            key={fq}
                            type="button"
                            disabled={loading}
                            onClick={() => void submitQuestion(fq)}
                            className="worker-chip inline-flex min-h-[44px] items-center rounded-full border border-[#D9E2EC] bg-[#F5F7FA] px-3.5 py-1.5 text-xs font-medium text-[#334E68] hover:border-[#102A43] hover:text-[#102A43] cursor-pointer"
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

            {loading && (
              <div className="rounded-xl border border-[#D9E2EC] bg-white px-3.5 py-2.5 text-sm font-medium text-[#334E68]">
                Checking your assigned tasks...
              </div>
            )}

            {errorMsg && (
              <Alert tone="warning" title="Smart assistance update">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{errorMsg}</span>
                  {failedQuestion && (
                    <WorkerActionButton
                      tone="glass"
                      size="sm"
                      onClick={() => void submitQuestion(failedQuestion)}
                    >
                      Try again
                    </WorkerActionButton>
                  )}
                </div>
              </Alert>
            )}
          </div>
        )}

        {/* Mobile-friendly Ask Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor="worker-assistant-input" className="sr-only">
            Ask a question about your work
          </label>
          <input
            id="worker-assistant-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask what to do next or what your photo should show..."
            maxLength={350}
            disabled={loading}
            className="min-h-[44px] flex-1 rounded-xl border border-[#D9E2EC] bg-white px-3.5 py-2 text-sm text-[#102A43] placeholder:text-[#52677D] focus:border-[#102A43] focus:outline-none"
          />
          <WorkerActionButton
            type="submit"
            tone="navy"
            size="md"
            beam
            shimmer
            magnetic
            loading={loading}
            loadingLabel="Asking..."
            succeeded={assistantSucceeded}
            successLabel="Answered"
            disabled={question.trim().length < 3}
            className="shrink-0"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Ask</span>
          </WorkerActionButton>
        </form>

        <p className="text-xs leading-relaxed text-[#52677D]">
          Guidance uses only your assigned tasks. Your manager still reviews and approves every photo.
        </p>
      </div>
    </section>
  );
}
