import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const migrationsByName = new Map(
  migrationFiles.map((name) => [
    name,
    fs.readFileSync(path.join(migrationsDir, name), "utf8"),
  ])
);

const migration1 = migrationsByName.get("0001_core_schema_and_rls.sql") ?? "";
const migration10 =
  migrationsByName.get("0010_harden_rls_helpers_and_policies.sql") ?? "";

function stripComments(sql: string): string {
  return sql.replace(/('(?:''|[^'])*')|--[^\r\n]*|\/\*[\s\S]*?\*\//g, (m, str) =>
    str ? m : " "
  );
}

function maskDollarQuotedBodies(sql: string): string {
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
          out += `${tag}/*body*/${tag}`;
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

function normalizeArgs(rawArgs: string): string {
  if (!rawArgs.trim()) return "";
  return rawArgs
    .split(",")
    .map((param) => {
      const cleaned = param
        .replace(/\bDEFAULT\b[\s\S]*$/i, "")
        .replace(/\b(?:IN|OUT|INOUT|VARIADIC)\b/gi, "")
        .trim()
        .replace(/\s+/g, " ");
      const typeMatch = cleaned.match(
        /(DOUBLE PRECISION|CHARACTER VARYING|TIMESTAMP WITH TIME ZONE|TIMESTAMP WITHOUT TIME ZONE|TIME WITH TIME ZONE|BIGSERIAL|BIGINT|INTEGER|NUMERIC|BOOLEAN|TIMESTAMPTZ|TEXT\[\]|TEXT|UUID|JSONB|DATE|SERIAL|INT)(?:\s*\([^)]*\))?(?:\s*\[\s*\])?$/i
      );
      return (typeMatch ? typeMatch[1] : cleaned).toUpperCase();
    })
    .join(", ");
}

type FnPrivState = {
  revokedFromPublic: boolean;
  grants: Set<string>;
};

function evaluateFunctionAcls(
  docs: Array<{ name: string; sql: string }>
): Map<string, FnPrivState> {
  const map = new Map<string, FnPrivState>();
  for (const { sql } of docs) {
    const cleanTop = maskDollarQuotedBodies(stripComments(sql));
    for (const stmt of cleanTop.split(";")) {
      const createMatch = stmt.match(
        /^\s*CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)/i
      );
      if (createMatch) {
        const key = `${createMatch[1].toLowerCase()}(${normalizeArgs(createMatch[2])})`;
        if (!map.has(key)) {
          map.set(key, {
            revokedFromPublic: false,
            grants: new Set(["public"]),
          });
        }
        continue;
      }

      const revokeMatch = stmt.match(
        /^\s*REVOKE\s+(?:ALL|EXECUTE)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s+FROM\s+(.+)$/i
      );
      if (revokeMatch) {
        const key = `${revokeMatch[1].toLowerCase()}(${normalizeArgs(revokeMatch[2])})`;
        const state = map.get(key) ?? {
          revokedFromPublic: false,
          grants: new Set(["public"]),
        };
        for (const role of revokeMatch[3].split(",").map((r) => r.trim().toLowerCase())) {
          if (role === "public") {
            state.revokedFromPublic = true;
            state.grants.delete("public");
          } else {
            state.grants.delete(role);
          }
        }
        map.set(key, state);
        continue;
      }

      const grantMatch = stmt.match(
        /^\s*GRANT\s+(?:EXECUTE|ALL)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s+TO\s+(.+)$/i
      );
      if (grantMatch) {
        const key = `${grantMatch[1].toLowerCase()}(${normalizeArgs(grantMatch[2])})`;
        const state = map.get(key) ?? {
          revokedFromPublic: false,
          grants: new Set(["public"]),
        };
        for (const role of grantMatch[3].split(",").map((r) => r.trim().toLowerCase())) {
          if (role === "public") {
            state.revokedFromPublic = false;
            state.grants.add("public");
          } else {
            state.grants.add(role);
          }
        }
        map.set(key, state);
      }
    }
  }
  return map;
}

function canExecute(state: FnPrivState | undefined, role: string): boolean {
  if (!state) return false;
  return state.grants.has(role) || state.grants.has("public") || !state.revokedFromPublic;
}

interface ParsedPolicy {
  table: string;
  name: string;
  command: string;
  roles: string[];
  usingClause: string;
  withCheckClause: string;
}

function parseActivePolicies(docs: Array<{ name: string; sql: string }>): ParsedPolicy[] {
  let active: ParsedPolicy[] = [];
  for (const { sql } of docs) {
    const cleanTop = maskDollarQuotedBodies(stripComments(sql));
    for (const stmt of cleanTop.split(";")) {
      const dropMatch = stmt.match(
        /^\s*DROP POLICY(?:\s+IF EXISTS)?\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)\s*$/i
      );
      if (dropMatch) {
        const targetName = (dropMatch[1] ?? dropMatch[2]).toLowerCase();
        const targetTable = dropMatch[3].toLowerCase();
        active = active.filter(
          (p) => !(p.table === targetTable && p.name.toLowerCase() === targetName)
        );
        continue;
      }

      const createMatch = stmt.match(
        /^\s*CREATE POLICY\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)(?:\s+AS\s+(?:PERMISSIVE|RESTRICTIVE))?(?:\s+FOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE))?(?:\s+TO\s+([a-zA-Z0-9_,\s]+?))?\s+([\s\S]+)$/i
      );
      if (createMatch) {
        const clause = createMatch[6];
        const usingIdx = clause.search(/\bUSING\s*\(/i);
        const checkIdx = clause.search(/\bWITH CHECK\s*\(/i);
        const usingClause =
          usingIdx !== -1
            ? clause.slice(usingIdx, checkIdx !== -1 ? checkIdx : undefined).trim()
            : "";
        const withCheckClause = checkIdx !== -1 ? clause.slice(checkIdx).trim() : "";

        active.push({
          name: createMatch[1] ?? createMatch[2],
          table: createMatch[3].toLowerCase(),
          command: (createMatch[4] ?? "ALL").toUpperCase(),
          roles: (createMatch[5] ?? "public")
            .split(",")
            .map((r) => r.trim().toLowerCase())
            .filter(Boolean),
          usingClause,
          withCheckClause,
        });
      }
    }
  }
  return active;
}

const allMigrationDocs = migrationFiles.map((name) => ({
  name,
  sql: migrationsByName.get(name) ?? "",
}));

describe("Migration 0010: RLS Helper Grants, Trigger search_path, Policies & Storage Invariants", () => {
  it("contains zero destructive DDL and adds zero new tables", () => {
    expect(migration10).not.toBe("");
    const clean10 = stripComments(migration10);
    expect(clean10).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(clean10).not.toMatch(/\bTRUNCATE\b/i);
    expect(clean10).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(clean10).not.toMatch(/\bCREATE\s+TABLE\b/i);
  });

  it("chronologically blocks PUBLIC and anon from invoking 0001 SECURITY DEFINER RLS helpers", () => {
    const acls = evaluateFunctionAcls(allMigrationDocs);
    const helpers = [
      "is_project_member(UUID, UUID)",
      "has_project_role(UUID, UUID, TEXT[])",
      "is_assigned_worker(UUID, UUID)",
      "can_view_profile(UUID, UUID)",
    ];

    for (const sig of helpers) {
      const state = acls.get(sig);
      expect(state, `Missing ACL state for ${sig}`).toBeDefined();
      expect(state!.revokedFromPublic).toBe(true);
      expect(canExecute(state, "public")).toBe(false);
      expect(canExecute(state, "anon")).toBe(false);
      expect(canExecute(state, "authenticated")).toBe(true);
      expect(canExecute(state, "service_role")).toBe(true);
    }
  });

  it("pins fixed search_path = public on all 8 trigger functions lacking one in 0001-0007", () => {
    const clean10 = stripComments(migration10);
    const triggerFns = [
      "set_updated_at",
      "prevent_profile_privilege_escalation",
      "ensure_milestone_site_project",
      "prevent_direct_milestone_status_tampering",
      "ensure_assignment_integrity",
      "prevent_milestone_history_mutation",
      "prevent_penalty_history_mutation",
      "guard_notification_recipient_update",
    ];

    for (const fn of triggerFns) {
      expect(clean10).toMatch(
        new RegExp(`ALTER FUNCTION public\\.${fn}\\(\\)\\s+SET search_path = public;`, "i")
      );
    }
    expect(clean10).not.toMatch(/\bpg_temp\b/i);
  });

  it("enforces DB-level manager self-demotion guard and notification member scoping", () => {
    const activePolicies = parseActivePolicies(allMigrationDocs);

    const memberUpdate = activePolicies.find(
      (p) => p.table === "project_members" && p.name === "project_members_update_managers"
    );
    expect(memberUpdate).toBeDefined();
    expect(memberUpdate!.command).toBe("UPDATE");
    expect(memberUpdate!.roles).toEqual(["authenticated"]);
    expect(memberUpdate!.usingClause).toContain("user_id <> auth.uid()");
    expect(memberUpdate!.withCheckClause).toContain("user_id <> auth.uid()");

    const notifUpdate = activePolicies.find(
      (p) => p.table === "notifications" && p.name === "notifications_update_own_read_at"
    );
    expect(notifUpdate).toBeDefined();
    expect(notifUpdate!.command).toBe("UPDATE");
    expect(notifUpdate!.roles).toEqual(["authenticated"]);
    expect(notifUpdate!.usingClause).toContain("recipient_user_id = auth.uid()");
    expect(notifUpdate!.usingClause).toContain("public.is_project_member(project_id, auth.uid())");
    expect(notifUpdate!.withCheckClause).toContain("recipient_user_id = auth.uid()");
    expect(notifUpdate!.withCheckClause).toContain("public.is_project_member(project_id, auth.uid())");
  });

  it("keeps evidence storage bucket private, tiered in size, and free of permissive storage.objects policies", () => {
    expect(migration1).toMatch(/VALUES\s*\(\s*'evidence',\s*'evidence',\s*FALSE,\s*5242880,/i);
    expect(migration1).toContain("file_size_bytes <= 10485760");

    const imageValidation = fs.readFileSync(
      path.resolve(process.cwd(), "lib/server/image-validation.ts"),
      "utf8"
    );
    expect(imageValidation).toContain("MAX_EVIDENCE_BYTES = 4 * 1024 * 1024");

    for (const { name, sql } of allMigrationDocs) {
      const cleanTop = maskDollarQuotedBodies(stripComments(sql));
      expect(
        cleanTop,
        `${name} must not create direct client storage.objects policies`
      ).not.toMatch(/CREATE POLICY[\s\S]*?ON\s+storage\.objects\b/i);
    }
  });

  it("detects intentional regressions if anon execute is re-granted or self-demotion guard is dropped", () => {
    const reopenedAnon = evaluateFunctionAcls([
      ...allMigrationDocs,
      {
        name: "0011_bad_anon_grant.sql",
        sql: "GRANT EXECUTE ON FUNCTION public.is_project_member(UUID, UUID) TO anon;",
      },
    ]);
    expect(canExecute(reopenedAnon.get("is_project_member(UUID, UUID)"), "anon")).toBe(true);

    const droppedSelfGuard = parseActivePolicies([
      ...allMigrationDocs,
      {
        name: "0011_bad_member_policy.sql",
        sql: `
          DROP POLICY IF EXISTS "project_members_update_managers" ON public.project_members;
          CREATE POLICY "project_members_update_managers"
            ON public.project_members FOR UPDATE TO authenticated
            USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager']))
            WITH CHECK (public.has_project_role(project_id, auth.uid(), ARRAY['manager']));
        `,
      },
    ]);
    const mutated = droppedSelfGuard.find(
      (p) => p.table === "project_members" && p.name === "project_members_update_managers"
    );
    expect(mutated!.usingClause).not.toContain("user_id <> auth.uid()");
  });
});
