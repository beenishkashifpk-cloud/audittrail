import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const sql = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0015_ai_evidence_analyses.sql"),
  "utf8"
);

describe("Migration 0015 AI Evidence Analyses SQL invariants", () => {
  it("enables RLS with Manager-only SELECT and zero client writes", () => {
    expect(sql).toContain("ALTER TABLE public.ai_evidence_analyses ENABLE ROW LEVEL SECURITY;");
    expect(sql).toMatch(/CREATE POLICY "ai_analyses_select_managers"[\s\S]*?FOR SELECT[\s\S]*?TO authenticated[\s\S]*?ARRAY\['manager'\]/i);
    expect(sql).not.toMatch(/FOR\s+(INSERT|UPDATE|DELETE|ALL)/i);
    expect(sql).not.toMatch(/ARRAY\[[^\]]*'client'/i);
    expect(sql).not.toMatch(/ARRAY\[[^\]]*'worker'/i);
  });

  it("enforces active-job uniqueness, allowlisted models, and immutability", () => {
    expect(sql).toContain("idx_ai_analyses_one_active");
    expect(sql).toContain("WHERE status IN ('queued', 'processing')");
    expect(sql).toContain("'@cf/google/gemma-4-26b-a4b-it'");
    expect(sql).toContain("'@cf/meta/llama-3.2-11b-vision-instruct'");
    expect(sql).toContain("CONSTRAINT chk_ai_completed_has_result");
    expect(sql).toContain("trg_ensure_ai_analysis_integrity");
    expect(sql).toContain("trg_prevent_completed_ai_analysis_mutation");
  });

  it("revokes public/anon/authenticated execute on trigger functions and restricts table ACLs", () => {
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.ai_evidence_analyses FROM PUBLIC, anon, authenticated;"
    );
    expect(sql).toContain(
      "GRANT SELECT ON TABLE public.ai_evidence_analyses TO authenticated;"
    );
    expect(sql).toContain(
      "GRANT ALL ON TABLE public.ai_evidence_analyses TO service_role;"
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.ensure_ai_analysis_integrity() FROM PUBLIC, anon, authenticated;"
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.prevent_completed_ai_analysis_mutation() FROM PUBLIC, anon, authenticated;"
    );
  });
});
