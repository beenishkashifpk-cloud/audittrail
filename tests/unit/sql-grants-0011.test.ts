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

const ALL_16_TABLES = [
  "profiles",
  "projects",
  "project_policies",
  "project_members",
  "sites",
  "site_coordinate_history",
  "milestones",
  "milestone_assignments",
  "submissions",
  "milestone_status_history",
  "weather_records",
  "penalty_assessments",
  "penalty_assessment_history",
  "notifications",
  "idempotency_keys",
  "api_rate_limits",
] as const;

function stripComments(sql: string): string {
  return sql.replace(/--[^\r\n]*|\/\*[\s\S]*?\*\//g, " ");
}

describe("Migration 0011: Explicit Least-Privilege Table & Sequence Grants", () => {
  const cleanSql = stripComments(migration11);

  it("contains zero destructive DDL and revokes default PUBLIC/anon/authenticated/service_role privileges first", () => {
    expect(cleanSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(cleanSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(cleanSql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(cleanSql).not.toMatch(/\bCREATE\s+TABLE\b/i);

    const revokeIdx = cleanSql.search(
      /REVOKE ALL ON TABLE[\s\S]*?FROM PUBLIC, anon, authenticated, service_role;/i
    );
    const serviceGrantIdx = cleanSql.search(
      /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\s\S]*?TO service_role;/i
    );
    expect(revokeIdx).toBeGreaterThan(-1);
    expect(serviceGrantIdx).toBeGreaterThan(revokeIdx);

    for (const table of ALL_16_TABLES) {
      expect(cleanSql).toMatch(
        new RegExp(
          `REVOKE ALL ON TABLE[\\s\\S]*?public\\.${table}\\b[\\s\\S]*?FROM PUBLIC, anon, authenticated, service_role;`,
          "i"
        )
      );
    }
    expect(cleanSql).toMatch(
      /REVOKE ALL ON SEQUENCE public\.api_rate_limits_id_seq\s+FROM PUBLIC, anon, authenticated, service_role;/i
    );
    expect(cleanSql).not.toMatch(/\bTO\s+(?:PUBLIC|anon)\b/i);
    expect(cleanSql).not.toMatch(/\bGRANT\b[^;]*\b(?:TRUNCATE|REFERENCES|TRIGGER|MAINTAIN)\b/i);
  });

  it("grants DML on all 16 tables and sequence USAGE on api_rate_limits_id_seq to service_role", () => {
    for (const table of ALL_16_TABLES) {
      expect(cleanSql).toMatch(
        new RegExp(
          `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\\s\\S]*?public\\.${table}\\b[\\s\\S]*?TO service_role;`,
          "i"
        )
      );
    }
    expect(cleanSql).toContain(
      "GRANT USAGE, SELECT ON SEQUENCE public.api_rate_limits_id_seq TO service_role;"
    );
  });

  it("grants exact least-privilege DML to authenticated while keeping server-only and append-only tables restricted", () => {
    expect(cleanSql).toContain(
      "GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, UPDATE ON TABLE public.projects TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, UPDATE ON TABLE public.project_policies TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_members TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, INSERT, UPDATE ON TABLE public.sites TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.site_coordinate_history TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, INSERT, UPDATE ON TABLE public.milestones TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, INSERT, UPDATE ON TABLE public.milestone_assignments TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.submissions TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.milestone_status_history TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.weather_records TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.penalty_assessments TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT ON TABLE public.penalty_assessment_history TO authenticated;"
    );
    expect(cleanSql).toContain(
      "GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;"
    );

    // Server-only tables must never be granted to authenticated
    expect(cleanSql).not.toMatch(
      /GRANT[^;]*public\.idempotency_keys[^;]*TO\s+authenticated/i
    );
    expect(cleanSql).not.toMatch(
      /GRANT[^;]*public\.api_rate_limits[^;]*TO\s+authenticated/i
    );
    expect(cleanSql).not.toMatch(
      /GRANT[^;]*api_rate_limits_id_seq[^;]*TO\s+authenticated/i
    );
  });
});
