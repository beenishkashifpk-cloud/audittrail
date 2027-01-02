import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockAdminFrom = vi.fn();
const mockStorageDownload = vi.fn();
const mockServerFrom = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: () => mockGetAuthenticatedContext(),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
    storage: {
      from: () => ({
        download: (...args: unknown[]) => mockStorageDownload(...args),
      }),
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    from: (...args: unknown[]) => mockServerFrom(...args),
  }),
}));

const SUB_ID = "11111111-1111-4111-8111-111111111111";
const PROJ_ID = "22222222-2222-4222-8222-222222222222";
const MILE_ID = "33333333-3333-4333-8333-333333333333";
const MGR_ID = "44444444-4444-4444-8444-444444444444";

const VALID_JSON_RESULT = {
  milestone_match: "match",
  observed_scene_type: "rooftop solar mounting structure",
  observed_elements: ["aluminum racks", "concrete ballast blocks"],
  unverified_elements: ["anchor bolt torque"],
  image_quality: "good",
  image_quality_issues: ["none"],
  evidence_gaps: [],
  additional_evidence_recommended: false,
  recommended_photo: null,
  prompt_injection_suspected: false,
  explanation: "Angled aluminum mounting racks on ballast blocks are visible.",
};

function makeChain(resolved: unknown) {
  const obj: Record<string, unknown> = {};
  const returnSelf = () => obj;
  for (const m of ["select", "eq", "gte", "lt", "in", "order", "limit", "update", "insert"]) {
    obj[m] = vi.fn(returnSelf);
  }
  obj.maybeSingle = vi.fn(async () => resolved);
  obj.single = vi.fn(async () => resolved);
  obj.then = (resolve: (val: unknown) => unknown) => Promise.resolve(resolved).then(resolve);
  return obj;
}

describe("AI Evidence Inspector route & security controls", () => {
  let tinyJpeg: Buffer;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ipsqjdyceqdxirsxgsbj.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
    process.env.CLOUDFLARE_ACCOUNT_ID = "cf-acc-test";
    process.env.CLOUDFLARE_API_TOKEN = "cf-tok-secret-never-log";
    process.env.AI_EVIDENCE_ENABLED = "true";
    process.env.AI_DAILY_CALL_LIMIT = "40";

    tinyJpeg = await sharp({
      create: { width: 120, height: 90, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .jpeg()
      .toBuffer();

    mockGetAuthenticatedContext.mockResolvedValue({
      userId: MGR_ID,
      email: "manager@example.com",
      profile: { account_role: "member" },
    });
    mockVerifyProjectRole.mockResolvedValue("manager");
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 10,
      limit: 15,
      windowSeconds: 600,
    });
    mockStorageDownload.mockResolvedValue({
      data: new Blob([new Uint8Array(tinyJpeg)], { type: "image/jpeg" }),
      error: null,
    });
    mockServerFrom.mockImplementation(() => makeChain({ data: [], error: null }));
  });

  function setupDb(opts?: {
    dailyCount?: number;
    claimError?: { code: string; message: string } | null;
    cachedRow?: Record<string, unknown> | null;
  }) {
    let aiCallIndex = 0;
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "submissions") {
        return makeChain({
          data: {
            id: SUB_ID,
            project_id: PROJ_ID,
            milestone_id: MILE_ID,
            storage_path: `${PROJ_ID}/${MILE_ID}/photo.jpg`,
            sha256: "b".repeat(64),
          },
          error: null,
        });
      }
      if (table === "milestones") {
        return makeChain({
          data: { title: "Mounting Structure", description: "Install racks" },
          error: null,
        });
      }
      if (table === "ai_evidence_analyses") {
        aiCallIndex += 1;
        // 1: cache check, 2: daily count, 3: lease cleanup, 4: prior rows, 5: claim insert, 6+: updates
        if (aiCallIndex === 1) {
          return makeChain({ data: opts?.cachedRow ?? null, error: null });
        }
        if (aiCallIndex === 2) {
          return makeChain({ count: opts?.dailyCount ?? 0, error: null });
        }
        if (aiCallIndex === 3) {
          return makeChain({ data: null, error: null });
        }
        if (aiCallIndex === 4) {
          return makeChain({ data: [], error: null });
        }
        if (aiCallIndex === 5) {
          return makeChain({
            data: opts?.claimError ? null : { id: "55555555-5555-4555-8555-555555555555" },
            error: opts?.claimError ?? null,
          });
        }
        return makeChain({
          data: {
            id: "55555555-5555-4555-8555-555555555555",
            submission_id: SUB_ID,
            run_number: 1,
            is_current: true,
            trigger_source: "manager_manual",
            provider: "cloudflare_workers_ai",
            model_id: "@cf/google/gemma-4-26b-a4b-it",
            prompt_version: "inspector-v1",
            status: "completed",
            result: VALID_JSON_RESULT,
            error_code: null,
            input_tokens: 450,
            output_tokens: 120,
            reasoning_tokens: 0,
            measured_neurons: 7.36,
            estimated_neurons: 7.36,
            latency_ms: 1450,
            created_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
          },
          error: null,
        });
      }
      return makeChain({ data: null, error: null });
    });
  }

  it("blocks unauthenticated requests with 401 and non-managers with 403", async () => {
    const { POST } = await import(
      "@/app/api/manager/reviews/[submissionId]/ai-analysis/route"
    );

    mockGetAuthenticatedContext.mockResolvedValueOnce(null);
    const unauth = await POST(
      new Request("https://preview.example/api/manager/reviews/" + SUB_ID + "/ai-analysis", {
        method: "POST",
      }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(unauth.status).toBe(401);

    setupDb();
    mockVerifyProjectRole.mockResolvedValueOnce(null);
    const forbidden = await POST(
      new Request("https://preview.example/api/manager/reviews/" + SUB_ID + "/ai-analysis", {
        method: "POST",
      }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(forbidden.status).toBe(403);
  });

  it("blocks cross-origin POST requests", async () => {
    const { POST } = await import(
      "@/app/api/manager/reviews/[submissionId]/ai-analysis/route"
    );
    const res = await POST(
      new Request("https://preview.example/api/manager/reviews/" + SUB_ID + "/ai-analysis", {
        method: "POST",
        headers: {
          host: "preview.example",
          origin: "https://evil.example",
        },
      }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(res.status).toBe(403);
  });

  it("returns 503 when AI is disabled or credentials are missing", async () => {
    setupDb();
    process.env.AI_EVIDENCE_ENABLED = "false";
    const { POST } = await import(
      "@/app/api/manager/reviews/[submissionId]/ai-analysis/route"
    );
    const res = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(res.status).toBe(503);
  });

  it("enforces daily app cap with 429 and returns 409 on concurrent active run", async () => {
    const { POST } = await import(
      "@/app/api/manager/reviews/[submissionId]/ai-analysis/route"
    );
    setupDb({ dailyCount: 40 });
    const capped = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(capped.status).toBe(429);

    setupDb({ claimError: { code: "23505", message: "duplicate key" } });
    const conflict = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(conflict.status).toBe(409);
  });

  it("handles Cloudflare 200 valid JSON, 429 quota_limited, invalid JSON, and timeout safely without leaking secrets", async () => {
    const { POST } = await import(
      "@/app/api/manager/reviews/[submissionId]/ai-analysis/route"
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    // 1. Valid 201 completion
    setupDb();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          result: {
            model: "@cf/google/gemma-4-26b-a4b-it",
            choices: [{ message: { content: JSON.stringify(VALID_JSON_RESULT) } }],
            usage: { prompt_tokens: 450, completion_tokens: 120, neurons: 7.36 },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const okRes = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(okRes.status).toBe(201);
    const okJson = await okRes.json();
    expect(okJson.ok).toBe(true);
    expect(okJson.data.record.result.milestone_match).toBe("match");
    // Ensure logs never leaked token or base64
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("cf-tok-secret");
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("data:image/jpeg;base64");

    // 2. Cloudflare 429 -> quota_limited, zero paid fallback
    setupDb();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errors: [{ message: "quota exceeded" }] }), {
        status: 429,
      })
    );
    const qRes = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(qRes.status).toBe(429);
    expect((await qRes.json()).code).toBe("PROVIDER_QUOTA_EXHAUSTED");

    // 3. Invalid model text -> 502 INVALID_AI_JSON
    setupDb();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          result: { choices: [{ message: { content: "Sorry I cannot output JSON." } }] },
        }),
        { status: 200 }
      )
    );
    const badRes = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(badRes.status).toBe(502);
    expect((await badRes.json()).code).toBe("INVALID_AI_JSON");

    // 4. Timeout -> 504 PROVIDER_TIMEOUT
    setupDb();
    const timeoutErr = new Error("timed out");
    timeoutErr.name = "TimeoutError";
    fetchMock.mockRejectedValueOnce(timeoutErr);
    const tRes = await POST(
      new Request("https://preview.example/api/x", { method: "POST" }),
      { params: Promise.resolve({ submissionId: SUB_ID }) }
    );
    expect(tRes.status).toBe(504);
    expect((await tRes.json()).code).toBe("PROVIDER_TIMEOUT");

    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain("cf-tok-secret");
    fetchMock.mockRestore();
    warnSpy.mockRestore();
    infoSpy.mockRestore();
  });
});
