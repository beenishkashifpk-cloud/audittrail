import { z } from "zod";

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

export const AI_LIMITATIONS_NOTE =
  "AI visual inspection is decision support only. It does not verify GPS location, photo originality, physical completion, safety compliance, or worker identity. Review Site Location and Photo Reuse checks separately. Final approval always requires a human Manager.";

export const AI_IMAGE_QUALITY_ISSUES = [
  "blur",
  "low_light",
  "overexposed",
  "glare",
  "obstruction",
  "low_resolution",
  "extreme_angle",
  "none",
] as const;

export type AiMilestoneMatch =
  | "match"
  | "partial_match"
  | "mismatch"
  | "uncertain";

export type AiImageQuality = "good" | "usable" | "poor";
export type AiImageQualityIssue = (typeof AI_IMAGE_QUALITY_ISSUES)[number];
export type AiAnalysisStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "quota_limited";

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

export function formatAiMatchLabel(match: AiMilestoneMatch): string {
  switch (match) {
    case "match":
      return "Looks right";
    case "partial_match":
      return "Partly right";
    case "mismatch":
      return "Doesn’t match";
    case "uncertain":
    default:
      return "Not sure";
  }
}

export function formatAiQualityLabel(quality: AiImageQuality): string {
  switch (quality) {
    case "good":
      return "Good";
    case "usable":
      return "Usable";
    case "poor":
    default:
      return "Poor";
  }
}

export function formatAiIssueLabel(issue: AiImageQualityIssue): string {
  switch (issue) {
    case "blur":
      return "Blurry";
    case "low_light":
      return "Too dark";
    case "overexposed":
      return "Overexposed";
    case "glare":
      return "Glare";
    case "obstruction":
      return "Obstructed";
    case "low_resolution":
      return "Low resolution";
    case "extreme_angle":
      return "Difficult angle";
    case "none":
    default:
      return "No issues";
  }
}

export function formatAiErrorMessage(errorCode: string | null): string {
  switch (errorCode) {
    case "PROVIDER_QUOTA_EXHAUSTED":
      return "Today's free Cloudflare Workers AI quota is exhausted. No paid fallback is used. Review the photo manually or retry after 00:00 UTC.";
    case "APP_DAILY_CAP_REACHED":
      return "Today's AuditTrail AI inspection cap has been reached to protect the free quota. Review manually or retry tomorrow.";
    case "PROVIDER_TIMEOUT":
      return "The AI vision service timed out. Your photo is unaffected — retry shortly or complete your review manually.";
    case "PROVIDER_UNAVAILABLE":
      return "The AI vision service is temporarily unavailable. Retry shortly or complete your review manually.";
    case "PROVIDER_AUTH_ERROR":
      return "AI provider credentials could not be verified by the server. Contact your project administrator.";
    case "EMPTY_AI_OUTPUT":
    case "INVALID_AI_JSON":
    case "INVALID_AI_SCHEMA":
      return "The AI model returned an unusable response format. You can retry once or review the photo manually.";
    case "LEASE_EXPIRED":
      return "A previous AI inspection attempt did not finish in time. You can safely run it again.";
    case "STORAGE_READ_FAILED":
      return "Could not read the private evidence image for AI inspection.";
    default:
      return "AI inspection could not be completed. Review the photo manually or try again.";
  }
}

export interface ApproveModalAiWarning {
  tone: "warning" | "danger";
  title: string;
  message: string;
}

/**
 * Produces a non-blocking warning inside the Manager's Approve confirmation modal
 * when AI Visual Inspection flagged a mismatch, uncertainty, poor quality, or
 * possible prompt injection. Never prevents a human Manager from approving.
 */
export function getApproveModalAiWarning(
  summary: AiEvidenceSummary | undefined
): ApproveModalAiWarning | null {
  const current = summary?.current;
  if (!current || current.status !== "completed" || !current.result) {
    return null;
  }
  const { milestone_match, image_quality, prompt_injection_suspected } =
    current.result;
  if (
    !prompt_injection_suspected &&
    milestone_match === "match" &&
    image_quality !== "poor"
  ) {
    return null;
  }
  const reasons: string[] = [];
  if (milestone_match !== "match") {
    reasons.push(formatAiMatchLabel(milestone_match));
  }
  if (image_quality === "poor") {
    reasons.push("Image: Poor");
  }
  if (prompt_injection_suspected) {
    reasons.push("Possible prompt-injection text inside image");
  }
  const isDanger = milestone_match === "mismatch" || prompt_injection_suspected;
  return {
    tone: isDanger ? "danger" : "warning",
    title: isDanger
      ? "AI Inspection Flagged Concerns"
      : "AI Inspection Needs Careful Review",
    message: `AI visual inspection reported: ${reasons.join(" · ")}. Confirm you personally inspected this photo before approving.`,
  };
}

const REJECTION_NOTE_HINT_PATTERN =
  /\b(retake|re-?upload|re-?submit|reject(?:ed)?|wrong photo|mismatch|not visible|blurry|too dark|resend|send\s+(?:me\s+)?again|snd\s+(?:me\s+)?again)\b/i;

/**
 * Non-blocking safeguard against accidental approval when the Manager's note
 * reads like a rejection or retake request.
 */
export function hasRejectionLikeNoteWording(note: string): boolean {
  const trimmed = note.trim();
  if (!trimmed) return false;
  return REJECTION_NOTE_HINT_PATTERN.test(trimmed);
}
