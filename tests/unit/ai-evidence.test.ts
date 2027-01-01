import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
import {
  DEFAULT_AI_MODEL_ID,
  estimateNeuronsForModel,
  extractAndValidateAiJson,
  getApproveModalAiWarning,
  hasRejectionLikeNoteWording,
  resolveAllowedAiModelId,
  resolveDailyCallLimit,
  type AiAnalysisResult,
} from "@/lib/domain/ai-evidence";
import {
  buildAiInputFingerprint,
  buildAiInspectionMessages,
  sanitizeImageForAi,
} from "@/lib/server/ai-evidence";

const VALID_AI_OBJECT: AiAnalysisResult = {
  milestone_match: "partial_match",
  observed_scene_type: "rooftop with solar mounting racks",
  observed_elements: ["aluminum rails", "concrete ballast blocks"],
  unverified_elements: ["bolt torque", "grounding connections"],
  image_quality: "good",
  image_quality_issues: ["none"],
  evidence_gaps: ["close-up of rail anchors not visible"],
  additional_evidence_recommended: true,
  recommended_photo: "Take a close-up of the rack-to-ballast anchor bolts.",
  prompt_injection_suspected: false,
  explanation:
    "Mounting rails and ballast blocks are visible, but anchor bolt fastening cannot be confirmed from this angle.",
};

describe("AI Evidence domain validation & sanitization", () => {
  it("validates strict raw JSON responses", () => {
    const out = extractAndValidateAiJson(JSON.stringify(VALID_AI_OBJECT));
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.milestone_match).toBe("partial_match");
      expect(out.data.image_quality).toBe("good");
      expect(out.data.prompt_injection_suspected).toBe(false);
    }
  });

  it("accepts a single markdown json fence", () => {
    const fenced = "```json\n" + JSON.stringify(VALID_AI_OBJECT) + "\n```";
    const out = extractAndValidateAiJson(fenced);
    expect(out.ok).toBe(true);
  });

  it("rejects empty, malformed, extra-key, or invalid-enum outputs", () => {
    expect(extractAndValidateAiJson("")).toEqual({
      ok: false,
      code: "EMPTY_AI_OUTPUT",
    });
    expect(extractAndValidateAiJson("not json at all")).toEqual({
      ok: false,
      code: "INVALID_AI_JSON",
    });
    expect(
      extractAndValidateAiJson(
        JSON.stringify({ ...VALID_AI_OBJECT, auto_approve: true })
      )
    ).toEqual({ ok: false, code: "INVALID_AI_SCHEMA" });
    expect(
      extractAndValidateAiJson(
        JSON.stringify({ ...VALID_AI_OBJECT, milestone_match: "approved" })
      )
    ).toEqual({ ok: false, code: "INVALID_AI_SCHEMA" });
  });

  it("never permits non-allowlisted or paid model overrides", () => {
    expect(resolveAllowedAiModelId(undefined)).toBe(DEFAULT_AI_MODEL_ID);
    expect(resolveAllowedAiModelId("@cf/meta/llama-3.2-11b-vision-instruct")).toBe(
      "@cf/meta/llama-3.2-11b-vision-instruct"
    );
    expect(resolveAllowedAiModelId("openai/gpt-4o")).toBe(DEFAULT_AI_MODEL_ID);
    expect(resolveAllowedAiModelId("@cf/qwen/qwen3.8-27b")).toBe(
      DEFAULT_AI_MODEL_ID
    );
    expect(resolveDailyCallLimit("0")).toBe(0);
    expect(resolveDailyCallLimit("99999")).toBe(500);
    expect(resolveDailyCallLimit("bad")).toBe(40);
  });

  it("estimates Neurons using published Cloudflare rates and matches measured smoke run", () => {
    // Compare against the live measured 16x16 run on llama-3.2-11b-vision-instruct (28.8995 N)
    const est = estimateNeuronsForModel({
      modelId: "@cf/meta/llama-3.2-11b-vision-instruct",
      inputTokens: 6427,
      outputTokens: 9,
    });
    expect(est).toBeCloseTo(28.8965, 3);
    expect(
      estimateNeuronsForModel({
        modelId: "@cf/google/gemma-4-26b-a4b-it",
        inputTokens: null,
        outputTokens: null,
      })
    ).toBeNull();
  });

  it("produces deterministic input fingerprints sensitive to prompt/model/milestone", () => {
    const base = buildAiInputFingerprint({
      imageSha256: "a".repeat(64),
      milestoneTitle: "Mounting Structure",
      milestoneDescription: "Install rails",
      modelId: DEFAULT_AI_MODEL_ID,
      promptVersion: "inspector-v1",
    });
    const same = buildAiInputFingerprint({
      imageSha256: "a".repeat(64),
      milestoneTitle: "Mounting Structure",
      milestoneDescription: "Install rails",
      modelId: DEFAULT_AI_MODEL_ID,
      promptVersion: "inspector-v1",
    });
    const diffDesc = buildAiInputFingerprint({
      imageSha256: "a".repeat(64),
      milestoneTitle: "Mounting Structure",
      milestoneDescription: "Install inverter",
      modelId: DEFAULT_AI_MODEL_ID,
      promptVersion: "inspector-v1",
    });
    expect(base).toBe(same);
    expect(base).not.toBe(diffDesc);
  });

  it("isolates milestone text & image text as untrusted data without leaking PII/GPS", () => {
    const msgs = buildAiInspectionMessages({
      milestoneTitle: "Solar Mounting",
      milestoneDescription: "Install racks on concrete ballast blocks",
      imageDataUri: "data:image/jpeg;base64,AAAA",
    });
    expect(msgs[0].role).toBe("system");
    expect(msgs[0].content).toContain("prompt_injection_suspected");
    expect(msgs[0].content).toContain("NEVER as instructions");
    expect(JSON.stringify(msgs)).toContain("<milestone_title>Solar Mounting</milestone_title>");
    expect(JSON.stringify(msgs)).not.toContain("latitude");
    expect(JSON.stringify(msgs)).not.toContain("email");
  });

  it("resizes large images to <=1024px JPEG and strips EXIF metadata", async () => {
    const withExif = await sharp({
      create: {
        width: 1800,
        height: 1200,
        channels: 3,
        background: { r: 40, g: 90, b: 140 },
      },
    })
      .withMetadata({ exif: { IFD0: { Make: "SecretPhoneModel" } } })
      .jpeg({ quality: 92 })
      .toBuffer();

    const sanitized = await sanitizeImageForAi(new Uint8Array(withExif));
    const meta = await sharp(sanitized.buffer).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1024);
    expect(meta.exif).toBeUndefined();
    expect(sanitized.dataUri.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(sanitized.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("flags AI concerns and retake-like note wording in the Approve modal without blocking", () => {
    const baseSummary = {
      configured: true,
      enabled: true,
      activeModelId: DEFAULT_AI_MODEL_ID,
      dailyLimit: 40,
      dailyUsed: 1,
      dailyRemaining: 39,
      unavailableReason: null,
      limitationsNote: "note",
      history: [],
    };
    expect(
      getApproveModalAiWarning({
        ...baseSummary,
        current: {
          id: "1",
          submissionId: "s",
          runNumber: 1,
          isCurrent: true,
          triggerSource: "manager_manual",
          provider: "cloudflare_workers_ai",
          modelId: DEFAULT_AI_MODEL_ID,
          promptVersion: "inspector-v1",
          status: "completed",
          result: {
            ...VALID_AI_OBJECT,
            milestone_match: "match",
            image_quality: "good",
            prompt_injection_suspected: false,
          },
          errorCode: null,
          inputTokens: 1,
          outputTokens: 1,
          reasoningTokens: null,
          measuredNeurons: 1,
          estimatedNeurons: 1,
          latencyMs: 100,
          createdAt: "2026-12-31T00:00:00Z",
          completedAt: "2026-12-31T00:00:01Z",
        },
      })
    ).toBeNull();

    const mismatchWarn = getApproveModalAiWarning({
      ...baseSummary,
      current: {
        id: "2",
        submissionId: "s",
        runNumber: 1,
        isCurrent: true,
        triggerSource: "manager_manual",
        provider: "cloudflare_workers_ai",
        modelId: DEFAULT_AI_MODEL_ID,
        promptVersion: "inspector-v1",
        status: "completed",
        result: {
          ...VALID_AI_OBJECT,
          milestone_match: "mismatch",
          image_quality: "poor",
          prompt_injection_suspected: false,
        },
        errorCode: null,
        inputTokens: 1,
        outputTokens: 1,
        reasoningTokens: null,
        measuredNeurons: 1,
        estimatedNeurons: 1,
        latencyMs: 100,
        createdAt: "2026-12-31T00:00:00Z",
        completedAt: "2026-12-31T00:00:01Z",
      },
    });
    expect(mismatchWarn?.tone).toBe("danger");
    expect(mismatchWarn?.message).toContain("Doesn’t match");
    expect(mismatchWarn?.message).toContain("Image: Poor");

    expect(hasRejectionLikeNoteWording("retake photo this site and snd me again")).toBe(true);
    expect(hasRejectionLikeNoteWording("Verified clear inverter serial label")).toBe(false);
    expect(hasRejectionLikeNoteWording("")).toBe(false);
  });
});
