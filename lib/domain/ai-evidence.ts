import { z } from "zod";
import {
  AI_IMAGE_QUALITY_ISSUES,
  AI_LIMITATIONS_NOTE,
  formatAiErrorMessage,
  formatAiIssueLabel,
  formatAiMatchLabel,
  formatAiQualityLabel,
  getApproveModalAiWarning,
  hasRejectionLikeNoteWording,
  type AiAnalysisStatus,
  type AiImageQuality,
  type AiImageQualityIssue,
  type AiMilestoneMatch,
  type ApproveModalAiWarning,
} from "./ai-ui";

export {
  AI_IMAGE_QUALITY_ISSUES,
  AI_LIMITATIONS_NOTE,
  formatAiErrorMessage,
  formatAiIssueLabel,
  formatAiMatchLabel,
  formatAiQualityLabel,
  getApproveModalAiWarning,
  hasRejectionLikeNoteWording,
};
export type {
  AiAnalysisStatus,
  AiImageQuality,
  AiImageQualityIssue,
  AiMilestoneMatch,
  ApproveModalAiWarning,
};

export const AI_PROVIDER = "cloudflare_workers_ai" as const;

export const AI_ALLOWED_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/meta/llama-3.2-11b-vision-instruct",
] as const;

export type AiModelId = (typeof AI_ALLOWED_MODELS)[number];

export const DEFAULT_AI_MODEL_ID: AiModelId = "@cf/google/gemma-4-26b-a4b-it";
export const BACKUP_AI_MODEL_ID: AiModelId = "@cf/meta/llama-3.2-11b-vision-instruct";

export const AI_PROMPT_VERSION = "inspector-v1";
export const DEFAULT_AI_DAILY_CALL_LIMIT = 40;
export const AI_LEASE_SECONDS = 90;

export const aiAnalysisResultSchema = z
  .object({
    milestone_match: z.enum(["match", "partial_match", "mismatch", "uncertain"]),
    observed_scene_type: z.string().trim().min(2).max(120),
    observed_elements: z
      .array(z.string().trim().min(1).max(140))
      .max(12),
    unverified_elements: z
      .array(z.string().trim().min(1).max(140))
      .max(12),
    image_quality: z.enum(["good", "usable", "poor"]),
    image_quality_issues: z
      .array(z.enum(AI_IMAGE_QUALITY_ISSUES))
      .max(8),
    evidence_gaps: z
      .array(z.string().trim().min(1).max(180))
      .max(8),
    additional_evidence_recommended: z.boolean(),
    recommended_photo: z.string().trim().min(1).max(260).nullable(),
    prompt_injection_suspected: z.boolean(),
    explanation: z.string().trim().min(5).max(800),
  })
  .strict();

export type AiAnalysisResult = z.infer<typeof aiAnalysisResultSchema>;

export interface AiAnalysisRecord {
  id: string;
  submissionId: string;
  runNumber: number;
  isCurrent: boolean;
  triggerSource: "manager_manual" | "auto_post_submit";
  provider: string;
  modelId: string;
  promptVersion: string;
  status: AiAnalysisStatus;
  result: AiAnalysisResult | null;
  errorCode: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  measuredNeurons: number | null;
  estimatedNeurons: number | null;
  latencyMs: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AiEvidenceSummary {
  configured: boolean;
  enabled: boolean;
  activeModelId: AiModelId;
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  unavailableReason: string | null;
  limitationsNote: string;
  current: AiAnalysisRecord | null;
  history: AiAnalysisRecord[];
}

export const triggerAiAnalysisSchema = z
  .object({
    forceRerun: z.boolean().optional(),
  })
  .strict();

/**
 * Validates and resolves an allowlisted free Cloudflare Vision model ID.
 * Never permits arbitrary or paid model substitution.
 */
export function resolveAllowedAiModelId(raw: string | undefined): AiModelId {
  const trimmed = raw?.trim();
  if (
    trimmed &&
    (AI_ALLOWED_MODELS as readonly string[]).includes(trimmed)
  ) {
    return trimmed as AiModelId;
  }
  return DEFAULT_AI_MODEL_ID;
}

export function resolveDailyCallLimit(raw: string | undefined): number {
  const num = Number(raw?.trim());
  if (!Number.isFinite(num) || num < 0) return DEFAULT_AI_DAILY_CALL_LIMIT;
  return Math.min(500, Math.floor(num));
}

/**
 * Deterministic Neuron estimate using Cloudflare's published unit rates
 * (clearly kept separate from provider-reported `measured_neurons`).
 */
export function estimateNeuronsForModel(params: {
  modelId: AiModelId;
  inputTokens: number | null;
  outputTokens: number | null;
}): number | null {
  const { modelId, inputTokens, outputTokens } = params;
  if (inputTokens === null && outputTokens === null) return null;
  const inTok = Math.max(0, inputTokens ?? 0);
  const outTok = Math.max(0, outputTokens ?? 0);
  const rates =
    modelId === "@cf/meta/llama-3.2-11b-vision-instruct"
      ? { inputPerM: 4410, outputPerM: 61493 }
      : { inputPerM: 9091, outputPerM: 27273 };
  const total = (inTok * rates.inputPerM + outTok * rates.outputPerM) / 1_000_000;
  return Math.round(total * 10000) / 10000;
}

/**
 * Extracts a single JSON object from raw model text (accepting at most one
 * surrounding markdown code fence) and validates strictly against Zod.
 */
export function extractAndValidateAiJson(
  rawText: string | null | undefined
):
  | { ok: true; data: AiAnalysisResult }
  | { ok: false; code: "EMPTY_AI_OUTPUT" | "INVALID_AI_JSON" | "INVALID_AI_SCHEMA" } {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { ok: false, code: "EMPTY_AI_OUTPUT" };
  }

  let candidate = rawText.trim();
  const fencedMatch = candidate.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch) {
    candidate = fencedMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    // Attempt one narrow extraction only if model added short prose around a single object
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace <= firstBrace) {
      return { ok: false, code: "INVALID_AI_JSON" };
    }
    try {
      parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } catch {
      return { ok: false, code: "INVALID_AI_JSON" };
    }
  }

  const validated = aiAnalysisResultSchema.safeParse(parsed);
  if (!validated.success) {
    return { ok: false, code: "INVALID_AI_SCHEMA" };
  }

  return { ok: true, data: validated.data };
}
