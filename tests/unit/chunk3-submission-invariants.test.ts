import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration4 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0004_worker_submission_rpc.sql"),
  "utf8"
);
const uploadRoute = fs.readFileSync(
  path.resolve(process.cwd(), "app/api/worker/submissions/route.ts"),
  "utf8"
);

describe("Chunk 3 Worker Submission Security, Atomicity & Cleanup Invariants", () => {
  it("locks milestone row FOR UPDATE and enforces active assignment & idempotency inside SQL RPC", () => {
    expect(migration4).toContain("CREATE OR REPLACE FUNCTION public.create_submission_atomic");
    expect(migration4).toMatch(/FROM public\.milestones[\s\S]*?FOR UPDATE;/);
    expect(migration4).toContain("public.is_assigned_worker(p_milestone_id, p_worker_id)");
    expect(migration4).toContain("IDEMPOTENCY_CONFLICT");
    expect(migration4).toContain(
      "ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography"
    );
    expect(migration4).toContain("INSERT INTO public.milestone_status_history");
    expect(migration4).toContain("GRANT EXECUTE ON FUNCTION public.create_submission_atomic");
    expect(migration4).toContain("TO service_role;");
  });

  it("never auto-approves milestones upon worker submission", () => {
    expect(migration4).toContain("status = 'submitted'");
    expect(migration4).not.toMatch(/UPDATE public\.milestones[\s\S]*?status = 'approved'/i);
  });

  it("validates image bytes, computes distance server-side via PostGIS, and cleans orphan Storage files", () => {
    expect(uploadRoute).toContain("validateUploadedImageBytes");
    expect(uploadRoute).toContain("compute_site_distance_meters");
    expect(uploadRoute).toContain("cleanupOrphanObject");
    expect(uploadRoute).toContain('.from("evidence")');
    expect(uploadRoute).toContain(".remove([storagePath])");
  });
});
