import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiError,
  apiSafeDatabaseError,
  apiSuccess,
  apiValidationError,
} from "@/lib/api/response";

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

  it("sanitizes PostgREST schema-cache and internal database errors without leaking RPC names", async () => {
    const schemaRes = apiSafeDatabaseError(
      "PROJECT_CREATE_FAILED",
      {
        message:
          "Could not find the function public.create_project_with_owner(p_code, p_description, p_name) in the schema cache",
      },
      "Unable to create project right now.",
      400
    );
    expect(schemaRes.status).toBe(503);
    const schemaBody = await schemaRes.json();
    expect(schemaBody.ok).toBe(false);
    expect(schemaBody.code).toBe("WORKSPACE_UNAVAILABLE");
    expect(schemaBody.message).not.toContain("create_project_with_owner");
    expect(schemaBody.message).not.toContain("schema cache");

    const dbRes = apiSafeDatabaseError(
      "QUERY_FAILED",
      { message: 'violates row-level security policy for relation "projects"' },
      "Unable to load projects right now.",
      500
    );
    expect(dbRes.status).toBe(500);
    const dbBody = await dbRes.json();
    expect(dbBody.ok).toBe(false);
    expect(dbBody.code).toBe("QUERY_FAILED");
    expect(dbBody.message).toBe("Unable to load projects right now.");
  });
});
