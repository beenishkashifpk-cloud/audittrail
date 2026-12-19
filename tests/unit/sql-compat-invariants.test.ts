import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const compatSql = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/pre_migration_compat.sql"),
  "utf8"
);

const migration1 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0001_core_schema_and_rls.sql"),
  "utf8"
);

const migration2 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0002_rpc_locking_geofence_phash.sql"),
  "utf8"
);

describe("Pre-Migration Compatibility SQL Static Invariants", () => {
  const [stepA, stepB = ""] = compatSql.split("-- STEP B (POST-0001)");

  it("never drops tables, truncates data, or deletes rows", () => {
    expect(compatSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(compatSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(compatSql).not.toMatch(/\bDELETE\s+FROM\b/i);
  });

  it("keeps STEP A safe before 0001 by deferring account_role inserts to dynamic STEP B", () => {
    expect(stepA).toBeTruthy();
    expect(stepB).toBeTruthy();

    // STEP A must never directly reference or insert into post-0001 tables before 0001 runs
    expect(stepA).not.toMatch(/\bINSERT\s+INTO\s+public\.profiles\b/i);

    // STEP B must check both profiles.account_role and projects before running dynamic INSERT
    expect(stepB).toContain("column_name = 'account_role'");
    expect(stepB).toContain("table_name = 'projects'");
    expect(stepB).toContain("EXECUTE $sql$");
    expect(stepB).toContain("ON CONFLICT DO NOTHING");
  });

  it("preserves legacy profiles.role cleanly and removes permissive legacy profile policies", () => {
    expect(stepA).toContain(
      "ALTER TABLE public.profiles RENAME COLUMN role TO legacy_schema_role;"
    );
    expect(stepA).toContain(
      "ALTER TABLE public.profiles ALTER COLUMN legacy_schema_role DROP NOT NULL;"
    );
    expect(stepA).toContain(
      "ADD COLUMN account_role TEXT NOT NULL DEFAULT 'member'"
    );
    expect(stepA).toContain("CHECK (account_role IN ('member', 'admin'))");

    // Independent cleanup must not touch 0001 profile policy names
    expect(stepA).toContain(
      "policyname NOT IN ('profiles_select_scoped', 'profiles_update_own_safe')"
    );
    expect(migration1).toContain('"profiles_select_scoped"');
    expect(migration1).toContain('"profiles_update_own_safe"');
  });

  it("renames colliding legacy PK constraints and indexes to match 0001 index names and locks down backup tables", () => {
    const renamedConstraints = [
      ["sites_pkey", "legacy_sites_backup_pkey"],
      ["milestones_pkey", "legacy_milestones_backup_pkey"],
      ["photos_pkey", "legacy_photos_backup_pkey"],
    ];
    for (const [oldName, newName] of renamedConstraints) {
      expect(stepA).toContain(`RENAME CONSTRAINT ${oldName} TO ${newName};`);
    }

    const expected0001Indexes = [
      ["idx_sites_location", "idx_legacy_sites_backup_location"],
      ["idx_milestones_site_id", "idx_legacy_milestones_backup_site_id"],
    ];
    for (const [oldIdx, newIdx] of expected0001Indexes) {
      expect(migration1).toContain(`CREATE INDEX IF NOT EXISTS ${oldIdx}`);
      expect(stepA).toContain(`ALTER INDEX public.${oldIdx} RENAME TO ${newIdx};`);
    }

    for (const backupTable of [
      "legacy_sites_backup",
      "legacy_milestones_backup",
      "legacy_photos_backup",
    ]) {
      expect(stepA).toContain(
        `ALTER TABLE public.${backupTable} ENABLE ROW LEVEL SECURITY;`
      );
      expect(stepA).toContain(
        `REVOKE ALL ON TABLE public.${backupTable} FROM PUBLIC, anon, authenticated;`
      );
    }
  });

  it("inspects dependent policies and routines before revoking public.current_user_role()", () => {
    expect(stepA).toContain("FROM pg_depend AS d");
    expect(stepA).toContain("FROM pg_policies AS p");
    expect(stepA).toContain("FROM pg_proc AS pr");
    expect(stepA).toContain("RAISE EXCEPTION 'Cannot revoke public.current_user_role() safely");
    expect(stepA).toContain(
      "REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon, authenticated;"
    );
    expect(migration2).not.toContain("current_user_role");
  });
});
