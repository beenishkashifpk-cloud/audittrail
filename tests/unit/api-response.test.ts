import { describe, expect, it } from "vitest";
import { z } from "zod";
import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";

describe("Structured API response helpers", () => {
  it("wraps success payloads consistently", async () => {
    const res = apiSuccess({ id: "abc" }, 201, { replayed: false });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ ok: true, data: { id: "abc" }, replayed: false });
  });

  it("wraps error payloads consistently", async () => {
    const res = apiError("FORBIDDEN", "Not allowed", 403);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body).toEqual({
      ok: false,
      code: "FORBIDDEN",
      message: "Not allowed",
    });
  });

  it("formats Zod validation errors into field maps", async () => {
    const schema = z.object({ name: z.string().min(2) });
    const parsed = schema.safeParse({ name: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const res = apiValidationError(parsed.error);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.code).toBe("VALIDATION_ERROR");
      expect(body.details?.fields).toBeDefined();
    }
  });
});
