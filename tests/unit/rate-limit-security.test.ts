import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockCreateAdminSupabaseClient = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: () => mockCreateAdminSupabaseClient(),
}));

import { checkRateLimit } from "@/lib/server/rate-limit";

describe("PostgreSQL sliding-window rate limiter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fails closed with unavailable=true on DB count errors when failClosed is enabled", async () => {
    mockCreateAdminSupabaseClient.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        gte: vi.fn(async () => ({ count: null, error: { message: "connection reset" } })),
      })),
    });

    const closed = await checkRateLimit({
      actorKey: "user-1",
      endpoint: "POST:/api/projects",
      limit: 10,
      windowSeconds: 3600,
      failClosed: true,
    });
    expect(closed.allowed).toBe(false);
    expect(closed.unavailable).toBe(true);

    const open = await checkRateLimit({
      actorKey: "user-1",
      endpoint: "GET:/non-critical",
      limit: 10,
      windowSeconds: 60,
    });
    expect(open.allowed).toBe(true);
    expect(open.unavailable).toBeUndefined();
  });

  it("fails closed when insert errors or client throws unexpectedly", async () => {
    mockCreateAdminSupabaseClient.mockReturnValueOnce({
      from: vi.fn((table: string) =>
        table === "api_rate_limits"
          ? {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              gte: vi.fn(async () => ({ count: 0, error: null })),
              insert: vi.fn(async () => ({ error: { message: "write failed" } })),
            }
          : {}
      ),
    });

    const insertFail = await checkRateLimit({
      actorKey: "user-1",
      endpoint: "POST:/api/worker/submissions",
      limit: 20,
      windowSeconds: 600,
      failClosed: true,
    });
    expect(insertFail.allowed).toBe(false);
    expect(insertFail.unavailable).toBe(true);

    mockCreateAdminSupabaseClient.mockImplementationOnce(() => {
      throw new Error("network down");
    });

    const thrown = await checkRateLimit({
      actorKey: "user-1",
      endpoint: "POST:/api/projects",
      limit: 10,
      windowSeconds: 3600,
      failClosed: true,
    });
    expect(thrown.allowed).toBe(false);
    expect(thrown.unavailable).toBe(true);
  });
});
