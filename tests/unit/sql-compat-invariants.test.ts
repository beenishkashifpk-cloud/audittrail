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

const migrationFiles = fs
  .readdirSync(path.resolve(process.cwd(), "supabase/migrations"))
  .filter((name) => name.endsWith(".sql"))
  .sort();

const migrationsByName = new Map(
  migrationFiles.map((name) => [
    name,
    fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations", name),
      "utf8"
    ),
  ])
);

const allMigrationsSql = migrationFiles
  .map((name) => migrationsByName.get(name) ?? "")
  .join("\n\n");

function stripComments(sql: string): string {
  return sql.replace(/('(?:''|[^'])*')|--[^\r\n]*|\/\*[\s\S]*?\*\//g, (m, str) =>
    str ? m : " "
  );
}

function stripDollarQuotedBlocks(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          j += 2;
        } else if (sql[j] === "'") {
          j += 1;
          break;
        } else {
          j += 1;
        }
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }

    if (sql[i] === "$") {
      const tagMatch = sql.slice(i).match(/^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx !== -1) {
          out += " $$ /*dollar*/ $$ ";
          i = closeIdx + tag.length;
          continue;
        }
      }
    }

    out += sql[i];
    i += 1;
  }
  return out;
}

function evaluateCompatSql(
  compat: string,
  migrations: Array<{ name: string; sql: string }>
) {
  const [stepA = "", stepB = ""] = compat.split("-- STEP B (POST-0001)");
  const combinedClean = migrations.map((m) => stripComments(m.sql)).join("\n\n");
  const topLevelClean = migrations
    .map((m) => stripDollarQuotedBlocks(stripComments(m.sql)))
    .join("\n\n");

  const hasDestructiveDdl =
    /\bDROP\s+TABLE\b/i.test(stripComments(compat)) ||
    /\bTRUNCATE\b/i.test(stripComments(compat)) ||
    /\bDELETE\s+FROM\b/i.test(stripComments(compat));

  const createdIndexes = [
    ...topLevelClean.matchAll(
      /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)/gi
    ),
  ].map((m) => ({
    idempotent: Boolean(m[1]),
    indexName: m[2].toLowerCase(),
    tableName: m[3].toLowerCase(),
  }));

  const stepBInsertMatch = stepB.match(
    /INSERT INTO public\.profiles\s*\(([^)]+)\)\s*SELECT[\s\S]*?FROM auth\.users[\s\S]*?ON CONFLICT DO NOTHING;/i
  );

  return {
    stepA,
    stepB,
    hasDestructiveDdl,
    hasCurrentUserRoleInMigrations: /\bcurrent_user_role\b/i.test(combinedClean),
    hasGetMyRoleInMigrations: /\bget_my_role\b/i.test(combinedClean),
    createdIndexes,
    stepBInsertColumns: stepBInsertMatch
      ? stepBInsertMatch[1].split(",").map((c) => c.trim().toLowerCase())
      : [],
    stepBInsertSql: stepBInsertMatch ? stepBInsertMatch[0] : "",
  };
}

describe("Pre-Migration Compatibility SQL Static Invariants", () => {
  const [stepA, stepB = ""] = compatSql.split("-- STEP B (POST-0001)");
  const allMigrationList = migrationFiles.map((name) => ({
    name,
    sql: migrationsByName.get(name) ?? "",
  }));
  const evaluated = evaluateCompatSql(compatSql, allMigrationList);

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

  it("inspects dependent policies and routines before revoking public.current_user_role() and public.get_my_role()", () => {
    expect(stepA).toContain('DROP POLICY IF EXISTS "profiles_select" ON public.profiles;');
    expect(stepA).toContain('DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;');
    expect(stepA).toContain("('public.current_user_role()', 'current_user_role')");
    expect(stepA).toContain("('public.get_my_role()', 'get_my_role')");
    expect(stepA).toContain("FROM pg_depend AS d");
    expect(stepA).toContain("FROM pg_policies AS p");
    expect(stepA).toContain("FROM pg_proc AS pr");
    expect(stepA).toContain("RAISE EXCEPTION 'Cannot revoke % safely");
    expect(stepA).toContain(
      "REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon, authenticated;"
    );
    expect(stepA).toContain(
      "REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon, authenticated;"
    );
    expect(stripComments(allMigrationsSql)).not.toMatch(/\bcurrent_user_role\b/i);
    expect(stripComments(allMigrationsSql)).not.toMatch(/\bget_my_role\b/i);
  });

  it("renames every colliding legacy schema.sql index and isolates all archived backup tables across 0001-0009", () => {
    expect(migrationFiles.length).toBeGreaterThanOrEqual(9);

    const legacyIndexRenames: Array<[string, string, string]> = [
      ["legacy_sites_backup", "idx_sites_location", "idx_legacy_sites_backup_location"],
      ["legacy_milestones_backup", "idx_milestones_site_id", "idx_legacy_milestones_backup_site_id"],
      ["legacy_milestones_backup", "idx_milestones_status", "idx_legacy_milestones_backup_status"],
      ["legacy_photos_backup", "idx_photos_milestone_id", "idx_legacy_photos_backup_milestone_id"],
      ["legacy_photos_backup", "idx_photos_uploaded_by", "idx_legacy_photos_backup_uploaded_by"],
      ["legacy_photos_backup", "idx_photos_file_hash", "idx_legacy_photos_backup_file_hash"],
      ["legacy_photos_backup", "idx_photos_phash", "idx_legacy_photos_backup_phash"],
    ];

    for (const [backupTable, oldIdx, newIdx] of legacyIndexRenames) {
      expect(stepA).toContain(`tablename = '${backupTable}' AND indexname = '${oldIdx}'`);
      expect(stepA).toContain(`ALTER INDEX public.${oldIdx} RENAME TO ${newIdx};`);
    }

    // Parse top-level CREATE [UNIQUE] INDEX statements across 0001-0009 (comment & dollar-body safe)
    const {
      createdIndexes,
      hasCurrentUserRoleInMigrations,
      hasGetMyRoleInMigrations,
      hasDestructiveDdl,
    } = evaluated;
    expect(hasDestructiveDdl).toBe(false);
    expect(hasCurrentUserRoleInMigrations).toBe(false);
    expect(hasGetMyRoleInMigrations).toBe(false);
    expect(createdIndexes.length).toBeGreaterThanOrEqual(18);

    const renamedBackupIndexes = new Set(legacyIndexRenames.map(([, , renamed]) => renamed));
    for (const idx of createdIndexes) {
      expect(idx.idempotent, `Index ${idx.indexName} must use IF NOT EXISTS`).toBe(true);
      expect(
        renamedBackupIndexes.has(idx.indexName),
        `Migration index ${idx.indexName} collides with archived backup index`
      ).toBe(false);
    }

    // Confirm post-0001 extension tables/indexes in 0006-0009 remain idempotent & collision-free
    const migration7TopLevel = stripDollarQuotedBlocks(
      stripComments(migrationsByName.get("0007_weather_penalties_notifications.sql") ?? "")
    );
    for (const expected0007Index of [
      "idx_penalty_history_milestone",
      "idx_penalty_history_project",
      "idx_notifications_dedupe_key",
      "idx_notifications_recipient_created",
    ]) {
      expect(createdIndexes.some((i) => i.indexName === expected0007Index)).toBe(true);
      expect(migration7TopLevel).toMatch(
        new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+IF\\s+NOT\\s+EXISTS\\s+${expected0007Index}\\b`, "i")
      );
    }

    // Confirm conflict guards run before archiving legacy tables and policies are cleaned on backup tables
    for (const [origTable, backupTable] of [
      ["photos", "legacy_photos_backup"],
      ["milestones", "legacy_milestones_backup"],
      ["sites", "legacy_sites_backup"],
    ]) {
      expect(stepA).toMatch(
        new RegExp(
          `table_name = '${backupTable}'[\\s\\S]*?RAISE EXCEPTION[\\s\\S]*?ALTER TABLE public\\.${origTable} RENAME TO ${backupTable};`
        )
      );
    }
    expect(stepA).toContain(
      "tablename IN ('legacy_sites_backup', 'legacy_milestones_backup', 'legacy_photos_backup')"
    );
    expect(stepA).toContain("DROP POLICY IF EXISTS %I ON %I.%I;");
  });

  it("handles repeat-run profile nullability safely and backfills only non-privileged member roles in STEP B", () => {
    // Repeat-run ELSIF branch must catch legacy_schema_role if a prior partial run left NOT NULL
    expect(stepA).toMatch(
      /column_name = 'legacy_schema_role'[\s\S]*?is_nullable = 'NO'[\s\S]*?ALTER TABLE public\.profiles ALTER COLUMN legacy_schema_role DROP NOT NULL;/
    );

    expect(evaluated.stepBInsertSql).not.toBe("");
    expect(evaluated.stepBInsertColumns).toEqual([
      "id",
      "full_name",
      "email",
      "account_role",
    ]);
    expect(evaluated.stepBInsertColumns).not.toContain("role");
    expect(evaluated.stepBInsertColumns).not.toContain("legacy_schema_role");
    expect(evaluated.stepBInsertSql).toContain("'member'");
    expect(evaluated.stepBInsertSql).not.toContain("'admin'");
    expect(evaluated.stepBInsertSql).toContain("u.deleted_at IS NULL");
  });

  it("flags destructive SQL, colliding non-idempotent indexes, legacy current_user_role leaks, and admin backfills in mutated fixtures", () => {
    const destructiveCompat = `${stepA}\nDROP TABLE public.sites;\n-- STEP B (POST-0001)\n${stepB}`;
    expect(evaluateCompatSql(destructiveCompat, allMigrationList).hasDestructiveDdl).toBe(true);

    const leakedRoleMigration = evaluateCompatSql(compatSql, [
      ...allMigrationList,
      {
        name: "0010_bad_legacy_call.sql",
        sql: "SELECT public.current_user_role(), public.get_my_role(); CREATE INDEX idx_legacy_sites_backup_location ON public.sites(location);",
      },
    ]);
    expect(leakedRoleMigration.hasCurrentUserRoleInMigrations).toBe(true);
    expect(leakedRoleMigration.hasGetMyRoleInMigrations).toBe(true);
    expect(
      leakedRoleMigration.createdIndexes.some(
        (i) => i.indexName === "idx_legacy_sites_backup_location" && !i.idempotent
      )
    ).toBe(true);

    const privilegeEscalatingBackfill = `${stepA}\n-- STEP B (POST-0001)\nBEGIN;\nDO $$\nBEGIN\nEXECUTE $sql$\nINSERT INTO public.profiles (id, full_name, email, account_role)\nSELECT u.id, u.email, u.email, 'admin' FROM auth.users u ON CONFLICT DO NOTHING;\n$sql$;\nEND;\n$$;\nCOMMIT;`;
    expect(evaluateCompatSql(privilegeEscalatingBackfill, allMigrationList).stepBInsertSql).toContain("'admin'");
  });
});
