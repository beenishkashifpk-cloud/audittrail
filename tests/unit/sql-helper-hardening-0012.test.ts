import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration11 = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0011_explicit_role_grants.sql"
  ),
  "utf8"
);

const migration12 = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0012_harden_rls_helper_auth_checks.sql"
  ),
  "utf8"
);

function stripComments(sql: string): string {
  return sql.replace(/--[^\r\n]*|\/\*[\s\S]*?\*\//g, " ");
}

function extractFunctionBlock(sql: string, fnName: string): string {
  const clean = stripComments(sql);
  const match = new RegExp(
    `CREATE(?:\\s+OR\\s+REPLACE)?\\s+FUNCTION\\s+(?:public\\.)?${fnName}\\s*\\(`,
    "i"
  ).exec(clean);
  if (!match) return "";
  const bodyOpen = clean.indexOf("$$", match.index);
  if (bodyOpen === -1) return "";
  const bodyClose = clean.indexOf("$$", bodyOpen + 2);
  if (bodyClose === -1) return "";
  const semi = clean.indexOf(";", bodyClose + 2);
  return semi === -1 ? clean.slice(match.index) : clean.slice(match.index, semi + 1);
}

describe("Migration 0011 PG16/17 compatibility & Migration 0012 helper hardening", () => {
  it("keeps 0011 executable SQL free of PG17-only MAINTAIN keyword while using REVOKE ALL", () => {
    const clean11 = stripComments(migration11);
    expect(clean11).not.toMatch(/\bMAINTAIN\b/i);
    expect(clean11).toMatch(
      /REVOKE ALL ON TABLE[\s\S]*?FROM PUBLIC, anon, authenticated, service_role;/i
    );
    expect(clean11).toMatch(
      /REVOKE ALL ON SEQUENCE public\.api_rate_limits_id_seq\s+FROM PUBLIC, anon, authenticated, service_role;/i
    );
  });

  it("contains zero destructive DDL and guards all 4 SECURITY DEFINER RLS helpers against user-ID probing", () => {
    const clean12 = stripComments(migration12);
    expect(clean12).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(clean12).not.toMatch(/\bTRUNCATE\b/i);
    expect(clean12).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(clean12).not.toMatch(/\bCREATE\s+TABLE\b/i);

    const helpers: Array<[string, string]> = [
      ["is_project_member", "p_user_id"],
      ["has_project_role", "p_user_id"],
      ["is_assigned_worker", "p_user_id"],
      ["can_view_profile", "p_viewer_id"],
    ];

    for (const [fnName, actorParam] of helpers) {
      const block = extractFunctionBlock(migration12, fnName);
      expect(block, `Missing ${fnName} in 0012`).not.toBe("");
      expect(block).toMatch(/SECURITY DEFINER/i);
      expect(block).toMatch(/SET search_path = public\b/i);
      expect(block).toContain(`${actorParam} IS NOT NULL`);
      expect(block).toContain("request.jwt.claim.role");
      expect(block).toContain("request.jwt.claims");
      expect(block).toContain("'service_role'");
      expect(block).toContain(`auth.uid() = ${actorParam}`);
      expect(block).toMatch(/COALESCE\([\s\S]*?FALSE\s*\)/i);
    }

    for (const sig of [
      "public.is_project_member(UUID, UUID)",
      "public.has_project_role(UUID, UUID, TEXT[])",
      "public.is_assigned_worker(UUID, UUID)",
      "public.can_view_profile(UUID, UUID)",
    ]) {
      expect(clean12).toContain(`REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC, anon;`);
      expect(clean12).toContain(
        `GRANT EXECUTE ON FUNCTION ${sig} TO authenticated, service_role;`
      );
    }
  });

  it("explicitly revokes PUBLIC, anon, and authenticated EXECUTE on all 10 trigger functions", () => {
    const clean12 = stripComments(migration12);
    const triggerFns = [
      "set_updated_at",
      "prevent_profile_privilege_escalation",
      "handle_new_user",
      "log_site_coordinate_change",
      "ensure_milestone_site_project",
      "prevent_direct_milestone_status_tampering",
      "ensure_assignment_integrity",
      "prevent_milestone_history_mutation",
      "prevent_penalty_history_mutation",
      "guard_notification_recipient_update",
    ];

    for (const fn of triggerFns) {
      expect(clean12).toContain(
        `REVOKE ALL ON FUNCTION public.${fn}() FROM PUBLIC, anon, authenticated;`
      );
    }
  });
});
