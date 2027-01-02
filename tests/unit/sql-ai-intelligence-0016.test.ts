import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const sql = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0016_ai_intelligence_reports.sql"),
  "utf8"
);

describe("Migration 0016 AI Intelligence Reports SQL invariants", () => {
  it("enables RLS with strict Manager-only SELECT and zero client writes", () => {
    expect(sql).toContain(
      "ALTER TABLE public.ai_intelligence_reports ENABLE ROW LEVEL SECURITY;"
    );
    expect(sql).toMatch(
      /CREATE POLICY "ai_intel_reports_select_managers"[\s\S]*?FOR SELECT[\s\S]*?TO authenticated[\s\S]*?ARRAY\['manager'\]/i
    );
    expect(sql).not.toMatch(/FOR\s+(INSERT|UPDATE|DELETE|ALL)/i);
    expect(sql).not.toMatch(/ARRAY\[[^\]]*'client'/i);
    expect(sql).not.toMatch(/ARRAY\[[^\]]*'worker'/i);
  });

  it("enforces report types, concurrent lock uniqueness, allowlisted models, and immutability", () => {
    expect(sql).toContain("report_type IN ('project_brief', 'weekly_report')");
    expect(sql).toContain("idx_ai_intel_one_active");
    expect(sql).toContain("WHERE status = 'processing'");
    expect(sql).toContain("'@cf/google/gemma-4-26b-a4b-it'");
    expect(sql).toContain("'@cf/meta/llama-3.2-11b-vision-instruct'");
    expect(sql).toContain("CONSTRAINT chk_ai_intel_completed_has_result");
    expect(sql).toContain("trg_prevent_completed_ai_report_mutation");
  });

  it("restricts table and trigger function ACLs to least privilege", () => {
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.ai_intelligence_reports FROM PUBLIC, anon, authenticated;"
    );
    expect(sql).toContain(
      "GRANT SELECT ON TABLE public.ai_intelligence_reports TO authenticated;"
    );
    expect(sql).toContain(
      "GRANT ALL ON TABLE public.ai_intelligence_reports TO service_role;"
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.prevent_completed_ai_report_mutation() FROM PUBLIC, anon, authenticated;"
    );
  });
});
