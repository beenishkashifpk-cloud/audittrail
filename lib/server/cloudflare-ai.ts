import "server-only";

import { sanitizeDatabaseError } from "@/lib/api/response";
import {
  resolveAllowedAiModelId,
  resolveDailyCallLimit,
  type AiModelId,
} from "@/lib/domain/ai-evidence";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const AI_ASSISTANT_QUOTA_ENDPOINT = "ai:provider:assistant";
export const AI_WORKER_QUOTA_ENDPOINT = "ai:provider:worker";
export const AI_CLIENT_QUOTA_ENDPOINT = "ai:provider:client";
const DEFAULT_AI_TIMEOUT_MS = 30_000;

export interface AiRuntimeConfig {
  enabled: boolean;
  configured: boolean;
  accountId: string;
  apiToken: string;
  activeModelId: AiModelId;
  dailyLimit: number;
}

export type CloudflareChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface CloudflareChatMessage {
  role: "system" | "user" | "assistant";
  content: string | CloudflareChatContentPart[];
}

export interface CloudflareCallResult {
  ok: boolean;
  httpStatus: number;
  errorCode: string | null;
  textOutput: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  measuredNeurons: number | null;
  latencyMs: number;
  returnedModel: string | null;
}

export function getAiRuntimeConfig(): AiRuntimeConfig {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim() ?? "";
  const enabled = process.env.AI_EVIDENCE_ENABLED?.trim() === "true";
  const configured = Boolean(accountId && apiToken);
  const activeModelId = resolveAllowedAiModelId(process.env.AI_MODEL_ID?.trim());
  const dailyLimit = resolveDailyCallLimit(
    process.env.AI_DAILY_CALL_LIMIT?.trim()
  );
  return {
    enabled,
    configured,
    accountId,
    apiToken,
    activeModelId,
    dailyLimit,
  };
}

export function getUtcDayStartIso(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  ).toISOString();
}

/**
 * Counts today's provider invocations across Photo Check, Intelligence Reports,
 * and Manager Assistant Q&A so free Cloudflare Neurons quota stays protected.
 */
export async function countTotalDailyAiCalls(): Promise<number> {
  const dayStartIso = getUtcDayStartIso();
  try {
    const admin = createAdminSupabaseClient();

    const safeCount = async (fn: () => PromiseLike<{ count: number | null; error: unknown }>): Promise<number> => {
      try {
        const res = await fn();
        if (res.error) {
          const { isMissingObject } = sanitizeDatabaseError(res.error, "");
          if (isMissingObject) return 0;
          return 0;
        }
        return typeof res.count === "number" ? res.count : 0;
      } catch {
        return 0;
      }
    };

    const [evidenceCount, intelligenceCount, assistantCount] = await Promise.all([
      safeCount(() =>
        admin
          .from("ai_evidence_analyses")
          .select("id", { count: "exact", head: true })
          .gte("created_at", dayStartIso)
          .in("status", ["processing", "completed", "failed"])
      ),
      safeCount(() =>
        admin
          .from("ai_intelligence_reports")
          .select("id", { count: "exact", head: true })
          .gte("created_at", dayStartIso)
          .in("status", ["processing", "completed", "failed"])
      ),
      safeCount(() =>
        admin
          .from("api_rate_limits")
          .select("id", { count: "exact", head: true })
          .in("endpoint", [
            AI_ASSISTANT_QUOTA_ENDPOINT,
            AI_WORKER_QUOTA_ENDPOINT,
            AI_CLIENT_QUOTA_ENDPOINT,
          ])
          .gte("created_at", dayStartIso)
      ),
    ]);

    return evidenceCount + intelligenceCount + assistantCount;
  } catch {
    return 0;
  }
}

export async function recordAiProviderCall(
  actorId: string,
  endpoint: string = AI_ASSISTANT_QUOTA_ENDPOINT
): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    await admin.from("api_rate_limits").insert({
      actor_key: actorId,
      endpoint,
    });
  } catch {
    // Best-effort quota telemetry; rate-limit checks already enforce hard caps.
  }
}

export async function recordAssistantProviderCall(actorId: string): Promise<void> {
  return recordAiProviderCall(actorId, AI_ASSISTANT_QUOTA_ENDPOINT);
}

function toOptionalNonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

function toOptionalNonNegativeFloat(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Number(value.toFixed(4))
    : null;
}

function extractCloudflareText(
  result: Record<string, unknown> | null
): string | null {
  if (!result) return null;
  const choices = result.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    if (typeof message?.content === "string") {
      return message.content;
    }
  }
  if (typeof result.response === "string") {
    return result.response;
  }
  return null;
}

/**
 * Shared server-side Cloudflare Workers AI REST invocation.
 * Zero silent fallback to paid models or external providers.
 */
export async function invokeCloudflareAi(params: {
  accountId: string;
  apiToken: string;
  modelId: AiModelId;
  messages: CloudflareChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  includeThinkingToggle?: boolean;
}): Promise<CloudflareCallResult> {
  const {
    accountId,
    apiToken,
    modelId,
    messages,
    maxTokens = 700,
    temperature = 0.1,
    timeoutMs = DEFAULT_AI_TIMEOUT_MS,
    includeThinkingToggle = modelId === "@cf/google/gemma-4-26b-a4b-it",
  } = params;

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    accountId
  )}/ai/run/${modelId}`;
  const payload: Record<string, unknown> = {
    messages,
    max_tokens: maxTokens,
    temperature,
    ...(includeThinkingToggle
      ? { chat_template_kwargs: { enable_thinking: false } }
      : {}),
  };

  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const latencyMs = Date.now() - t0;

    let json: Record<string, unknown> | null = null;
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      json = null;
    }

    // Retry ONCE without `chat_template_kwargs` if the endpoint rejects that optional param
    if (
      res.status === 400 &&
      includeThinkingToggle &&
      /chat_template_kwargs|enable_thinking|unknown|unexpected/i.test(
        JSON.stringify(json?.errors ?? "")
      )
    ) {
      return invokeCloudflareAi({
        accountId,
        apiToken,
        modelId,
        messages,
        maxTokens,
        temperature,
        timeoutMs,
        includeThinkingToggle: false,
      });
    }

    if (res.status === 429) {
      return {
        ok: false,
        httpStatus: 429,
        errorCode: "PROVIDER_QUOTA_EXHAUSTED",
        textOutput: null,
        inputTokens: null,
        outputTokens: null,
        reasoningTokens: null,
        measuredNeurons: null,
        latencyMs,
        returnedModel: null,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        httpStatus: res.status,
        errorCode: "PROVIDER_AUTH_ERROR",
        textOutput: null,
        inputTokens: null,
        outputTokens: null,
        reasoningTokens: null,
        measuredNeurons: null,
        latencyMs,
        returnedModel: null,
      };
    }

    if (!res.ok || json?.success === false) {
      const errBlob = JSON.stringify(json?.errors ?? "");
      const quotaLike = /quota|neuron|limit|capacity/i.test(errBlob);
      return {
        ok: false,
        httpStatus: res.status,
        errorCode: quotaLike
          ? "PROVIDER_QUOTA_EXHAUSTED"
          : "PROVIDER_UNAVAILABLE",
        textOutput: null,
        inputTokens: null,
        outputTokens: null,
        reasoningTokens: null,
        measuredNeurons: null,
        latencyMs,
        returnedModel: null,
      };
    }

    const resultObj =
      json?.result && typeof json.result === "object"
        ? (json.result as Record<string, unknown>)
        : null;
    const usage =
      resultObj?.usage && typeof resultObj.usage === "object"
        ? (resultObj.usage as Record<string, unknown>)
        : null;
    const completionDetails =
      usage?.completion_tokens_details &&
      typeof usage.completion_tokens_details === "object"
        ? (usage.completion_tokens_details as Record<string, unknown>)
        : null;

    return {
      ok: true,
      httpStatus: res.status,
      errorCode: null,
      textOutput: extractCloudflareText(resultObj),
      inputTokens: toOptionalNonNegativeInt(usage?.prompt_tokens),
      outputTokens: toOptionalNonNegativeInt(usage?.completion_tokens),
      reasoningTokens: toOptionalNonNegativeInt(
        completionDetails?.reasoning_tokens ?? usage?.reasoning_tokens
      ),
      measuredNeurons: toOptionalNonNegativeFloat(usage?.neurons),
      latencyMs,
      returnedModel:
        typeof resultObj?.model === "string" ? resultObj.model : null,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      httpStatus: isTimeout ? 504 : 502,
      errorCode: isTimeout ? "PROVIDER_TIMEOUT" : "PROVIDER_UNAVAILABLE",
      textOutput: null,
      inputTokens: null,
      outputTokens: null,
      reasoningTokens: null,
      measuredNeurons: null,
      latencyMs,
      returnedModel: null,
    };
  }
}
