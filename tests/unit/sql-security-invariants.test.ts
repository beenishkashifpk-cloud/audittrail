import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration1 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0001_core_schema_and_rls.sql"),
  "utf8"
);
const migration2 = fs.readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/0002_rpc_locking_geofence_phash.sql"),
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

function stripSqlComments(sql: string): string {
  return sql.replace(/('(?:''|[^'])*')|--[^\r\n]*|\/\*[\s\S]*?\*\//g, (m, str) =>
    str ? m : " "
  );
}

/**
 * Replaces dollar-quoted string bodies ($tag$...$tag$) with placeholders while
 * preserving single-quoted SQL literals, so top-level DDL/GRANT/REVOKE statement
 * splitting cannot misparse statements inside PL/pgSQL bodies or DO blocks.
 */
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

interface ParsedPolicy {
  migration: string;
  policyName: string;
  tableName: string;
  command: string;
  targetRoles: string[];
}

interface ParsedTrigger {
  migration: string;
  triggerName: string;
  timing: string;
  events: Set<string>;
  tableName: string;
  functionName: string;
}

interface MigrationDoc {
  name: string;
  sql: string;
}

function parsePoliciesForMigrations(migrations: MigrationDoc[]): ParsedPolicy[] {
  let active: ParsedPolicy[] = [];
  for (const { name, sql } of migrations) {
    const cleanTop = maskDollarQuotedBodies(stripSqlComments(sql));
    const statements = cleanTop.split(";");
    for (const stmt of statements) {
      const dropMatch = stmt.match(
        /^\s*DROP POLICY(?:\s+IF EXISTS)?\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)\s*$/i
      );
      if (dropMatch) {
        const droppedName = (dropMatch[1] ?? dropMatch[2]).toLowerCase();
        const tbl = dropMatch[3].toLowerCase();
        active = active.filter(
          (p) => !(p.tableName === tbl && p.policyName.toLowerCase() === droppedName)
        );
        continue;
      }

      const createMatch = stmt.match(
        /^\s*CREATE POLICY\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)(?:\s+AS\s+(?:PERMISSIVE|RESTRICTIVE))?(?:\s+FOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE))?(?:\s+TO\s+([a-zA-Z0-9_,\s]+?))?\s+(?:USING|WITH CHECK)\b[\s\S]*$/i
      );
      if (createMatch) {
        const policyName = createMatch[1] ?? createMatch[2];
        const tableName = createMatch[3].toLowerCase();
        const command = (createMatch[4] ?? "ALL").toUpperCase();
        const targetRoles = (createMatch[5] ?? "public")
          .split(",")
          .map((r) => r.trim().toLowerCase())
          .filter(Boolean);
        active.push({
          migration: name,
          policyName,
          tableName,
          command,
          targetRoles,
        });
      }
    }
  }
  return active;
}

function parseTriggersForMigrations(migrations: MigrationDoc[]): ParsedTrigger[] {
  let active: ParsedTrigger[] = [];
  for (const { name, sql } of migrations) {
    const cleanTop = maskDollarQuotedBodies(stripSqlComments(sql));
    const statements = cleanTop.split(";");
    for (const stmt of statements) {
      const dropMatch = stmt.match(
        /^\s*DROP TRIGGER(?:\s+IF EXISTS)?\s+([a-zA-Z0-9_]+)\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)\s*$/i
      );
      if (dropMatch) {
        const trg = dropMatch[1].toLowerCase();
        const tbl = dropMatch[2].toLowerCase();
        active = active.filter(
          (t) => !(t.triggerName === trg && t.tableName === tbl)
        );
        continue;
      }

      const createMatch = stmt.match(
        /^\s*CREATE(?:\s+OR\s+REPLACE)?\s+TRIGGER\s+([a-zA-Z0-9_]+)\s+(BEFORE|AFTER|INSTEAD OF)\s+([\s\S]+?)\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)(?:\s+FOR\s+EACH\s+(?:ROW|STATEMENT))?(?:\s+WHEN\s*\([\s\S]*?\))?\s+EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(\s*\)\s*$/i
      );
      if (createMatch) {
        const rawEvents = createMatch[3]
          .replace(/\bOF\s+[a-zA-Z0-9_,\s]+/gi, "")
          .toUpperCase();
        const events = new Set(
          rawEvents
            .split(/\bOR\b/i)
            .map((e) => e.trim())
            .filter(Boolean)
        );
        const triggerName = createMatch[1].toLowerCase();
        const tableName = createMatch[4].toLowerCase();
        active = active.filter(
          (t) => !(t.triggerName === triggerName && t.tableName === tableName)
        );
        active.push({
          migration: name,
          triggerName,
          timing: createMatch[2].toUpperCase(),
          events,
          tableName,
          functionName: createMatch[5].toLowerCase(),
        });
      }
    }
  }
  return active;
}

/**
 * Extracts a function definition including its exact opening/closing dollar-quote delimiter
 * (whether `$$` or `$body$` / `$tag$`) and any trailing clauses (`SECURITY DEFINER`, `SET search_path`) up to the terminating `;`.
 */
function extractFunctionBlock(sql: string, fnName: string): string {
  const clean = stripSqlComments(sql);
  const headerRegex = new RegExp(
    `CREATE(?:\\s+OR\\s+REPLACE)?\\s+FUNCTION\\s+(?:public\\.)?${fnName}\\s*\\(`,
    "i"
  );
  const match = headerRegex.exec(clean);
  if (!match) return "";

  let i = match.index;
  let depth = 0;
  let bodyStartIdx = -1;
  while (i < clean.length) {
    if (clean[i] === "(") depth += 1;
    else if (clean[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        bodyStartIdx = i + 1;
        break;
      }
    }
    i += 1;
  }
  if (bodyStartIdx === -1) return "";

  const rest = clean.slice(bodyStartIdx);
  const dollarMatch = rest.match(/\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
  if (!dollarMatch || dollarMatch.index === undefined) return "";

  const tag = dollarMatch[0];
  const openIdx = bodyStartIdx + dollarMatch.index;
  const closeIdx = clean.indexOf(tag, openIdx + tag.length);
  if (closeIdx === -1) return "";

  const afterBodyIdx = closeIdx + tag.length;
  const endSemi = clean.indexOf(";", afterBodyIdx);
  return endSemi === -1
    ? clean.slice(match.index)
    : clean.slice(match.index, endSemi + 1);
}

function normalizeSignatureArgs(rawArgs: string): string {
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
      if (typeMatch) {
        return typeMatch[1].toUpperCase();
      }
      return cleaned.toUpperCase();
    })
    .join(", ");
}

type FunctionAclState = {
  revokedFromPublic: boolean;
  explicitGrants: Set<string>;
};

function evaluateFunctionPrivilegesChronologically(
  migrations: MigrationDoc[]
): Map<string, FunctionAclState> {
  const privileges = new Map<string, FunctionAclState>();

  for (const { sql } of migrations) {
    const cleanTop = maskDollarQuotedBodies(stripSqlComments(sql));
    const statements = cleanTop.split(";");

    for (const stmt of statements) {
      const createMatch = stmt.match(
        /^\s*CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)/i
      );
      if (createMatch) {
        const fnKey = `${createMatch[1].toLowerCase()}(${normalizeSignatureArgs(createMatch[2])})`;
        if (!privileges.has(fnKey)) {
          // PostgreSQL grants EXECUTE to PUBLIC by default on newly created functions
          privileges.set(fnKey, {
            revokedFromPublic: false,
            explicitGrants: new Set<string>(["public"]),
          });
        }
        continue;
      }

      const revokeMatch = stmt.match(
        /^\s*REVOKE\s+(?:ALL|EXECUTE)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s+FROM\s+(.+)$/i
      );
      if (revokeMatch) {
        const fnKey = `${revokeMatch[1].toLowerCase()}(${normalizeSignatureArgs(revokeMatch[2])})`;
        const state = privileges.get(fnKey) ?? {
          revokedFromPublic: false,
          explicitGrants: new Set<string>(["public"]),
        };
        for (const role of revokeMatch[3].split(",").map((r) => r.trim().toLowerCase())) {
          if (role === "public") {
            state.revokedFromPublic = true;
            state.explicitGrants.delete("public");
          } else {
            state.explicitGrants.delete(role);
          }
        }
        privileges.set(fnKey, state);
        continue;
      }

      const grantMatch = stmt.match(
        /^\s*GRANT\s+(?:EXECUTE|ALL)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s+TO\s+(.+)$/i
      );
      if (grantMatch) {
        const fnKey = `${grantMatch[1].toLowerCase()}(${normalizeSignatureArgs(grantMatch[2])})`;
        const state = privileges.get(fnKey) ?? {
          revokedFromPublic: false,
          explicitGrants: new Set<string>(["public"]),
        };
        for (const role of grantMatch[3].split(",").map((r) => r.trim().toLowerCase())) {
          if (role === "public") {
            state.revokedFromPublic = false;
            state.explicitGrants.add("public");
          } else {
            state.explicitGrants.add(role);
          }
        }
        privileges.set(fnKey, state);
      }
    }
  }

  return privileges;
}

function canExecuteFunction(state: FunctionAclState | undefined, role: string): boolean {
  if (!state) return false;
  if (role === "service_role") {
    return (
      state.explicitGrants.has("service_role") ||
      state.explicitGrants.has("public") ||
      !state.revokedFromPublic
    );
  }
  return (
    state.explicitGrants.has(role) ||
    state.explicitGrants.has("public") ||
    !state.revokedFromPublic
  );
}

const allMigrationsList: MigrationDoc[] = migrationFiles.map((name) => ({
  name,
  sql: migrationsByName.get(name) ?? "",
}));

describe("SQL Migration Security & Architecture Invariants", () => {
  it("never reads client-supplied role from raw_user_meta_data in handle_new_user", () => {
    expect(migration1).not.toMatch(/raw_user_meta_data->>'role'/);
  });

  it("enables RLS on every created public table", () => {
    const tableMatches = [
      ...migration1.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/g),
    ].map((m) => m[1]);
    expect(tableMatches.length).toBeGreaterThanOrEqual(14);

    for (const table of tableMatches) {
      expect(
        migration1,
        `Missing ENABLE ROW LEVEL SECURITY for public.${table}`
      ).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
  });

  it("never grants workers direct UPDATE permission on milestones", () => {
    expect(migration1).not.toMatch(/Workers and managers can update milestones/i);
    expect(migration1).not.toMatch(
      /ON public\.milestones FOR UPDATE[^;]*?worker/i
    );
  });

  it("keeps penalty enforcement disabled by default until business rules are confirmed", () => {
    expect(migration1).toContain(
      "penalty_enforcement_enabled BOOLEAN NOT NULL DEFAULT FALSE"
    );
  });

  it("configures private non-public evidence storage bucket", () => {
    expect(migration1).toMatch(/VALUES\s*\(\s*'evidence',\s*'evidence',\s*FALSE/i);
  });

  it("uses real PostgreSQL FOR UPDATE row locking inside review_milestone_atomic", () => {
    expect(migration2).toContain("CREATE OR REPLACE FUNCTION public.review_milestone_atomic");
    expect(migration2).toMatch(/FROM public\.milestones[\s\S]*?FOR UPDATE;/);
  });

  it("passes longitude BEFORE latitude to PostGIS ST_MakePoint", () => {
    expect(migration2).toContain(
      "ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography"
    );
  });

  it("blocks direct PostgREST status tampering on milestones via trigger", () => {
    expect(migration1).toContain(
      "prevent_direct_milestone_status_tampering"
    );
  });

  it("enables Row Level Security across all 18 public tables created in 0001-0016 (comment-safe)", () => {
    expect(migrationFiles.length).toBeGreaterThanOrEqual(16);
    const createdTables = new Set<string>();
    const rlsEnabledTables = new Set<string>();

    for (const name of migrationFiles) {
      const clean = stripSqlComments(migrationsByName.get(name) ?? "");
      for (const match of clean.matchAll(
        /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)\s*\(/gi
      )) {
        createdTables.add(match[1].toLowerCase());
      }
      for (const match of clean.matchAll(
        /ALTER TABLE\s+(?:public\.)?([a-zA-Z0-9_]+)\s+ENABLE ROW LEVEL SECURITY\s*;/gi
      )) {
        rlsEnabledTables.add(match[1].toLowerCase());
      }
    }

    expect(createdTables.size).toBe(18);
    for (const table of createdTables) {
      expect(
        rlsEnabledTables.has(table),
        `Table public.${table} is missing ENABLE ROW LEVEL SECURITY`
      ).toBe(true);
    }
  });

  it("enforces append-only immutability on audit history tables and restricts notification client updates (0001, 0006, 0007)", () => {
    const policies = parsePoliciesForMigrations(allMigrationsList);
    const triggers = parseTriggersForMigrations(allMigrationsList);

    // History tables must expose only authenticated SELECT policies (no INSERT/UPDATE/DELETE/ALL, no anon/public)
    for (const appendOnlyTable of [
      "milestone_status_history",
      "penalty_assessment_history",
      "site_coordinate_history",
    ]) {
      const tablePolicies = policies.filter((p) => p.tableName === appendOnlyTable);
      expect(tablePolicies.length).toBeGreaterThanOrEqual(1);
      for (const pol of tablePolicies) {
        expect(
          pol.command,
          `Policy ${pol.policyName} on ${appendOnlyTable} must be SELECT-only`
        ).toBe("SELECT");
        expect(pol.targetRoles).toEqual(["authenticated"]);
      }
    }

    for (const serverOnlyTable of ["idempotency_keys", "api_rate_limits"]) {
      expect(
        policies.filter((p) => p.tableName === serverOnlyTable),
        `Server-only table ${serverOnlyTable} must have zero client policies`
      ).toEqual([]);
    }

    // 0006 BEFORE UPDATE OR DELETE trigger on milestone_status_history
    const milestoneHistoryTrigger = triggers.find(
      (t) => t.tableName === "milestone_status_history" && t.triggerName === "trg_prevent_milestone_history_mutation"
    );
    expect(milestoneHistoryTrigger).toBeDefined();
    expect(milestoneHistoryTrigger!.timing).toBe("BEFORE");
    expect(milestoneHistoryTrigger!.events.has("UPDATE")).toBe(true);
    expect(milestoneHistoryTrigger!.events.has("DELETE")).toBe(true);
    expect(milestoneHistoryTrigger!.functionName).toBe("prevent_milestone_history_mutation");

    const m6Body = extractFunctionBlock(
      migrationsByName.get("0006_manager_review_locking_and_helpers.sql") ?? "",
      "prevent_milestone_history_mutation"
    );
    expect(m6Body).toContain("RAISE EXCEPTION");

    // 0007 BEFORE UPDATE OR DELETE trigger on penalty_assessment_history
    const penaltyHistoryTrigger = triggers.find(
      (t) => t.tableName === "penalty_assessment_history" && t.triggerName === "trg_prevent_penalty_history_mutation"
    );
    expect(penaltyHistoryTrigger).toBeDefined();
    expect(penaltyHistoryTrigger!.timing).toBe("BEFORE");
    expect(penaltyHistoryTrigger!.events.has("UPDATE")).toBe(true);
    expect(penaltyHistoryTrigger!.events.has("DELETE")).toBe(true);
    expect(penaltyHistoryTrigger!.functionName).toBe("prevent_penalty_history_mutation");

    const m7HistoryBody = extractFunctionBlock(
      migrationsByName.get("0007_weather_penalties_notifications.sql") ?? "",
      "prevent_penalty_history_mutation"
    );
    expect(m7HistoryBody).toContain("RAISE EXCEPTION");

    // 0007 notification update policy must allow only authenticated SELECT/UPDATE (no INSERT/DELETE/ALL) and trigger must guard all non-read_at columns
    const notifPolicies = policies.filter((p) => p.tableName === "notifications");
    expect(notifPolicies.some((p) => p.command === "INSERT" || p.command === "DELETE" || p.command === "ALL")).toBe(false);
    expect(notifPolicies.every((p) => p.targetRoles.every((r) => r === "authenticated"))).toBe(true);
    expect(notifPolicies.some((p) => p.command === "UPDATE" && p.policyName === "notifications_update_own_read_at")).toBe(true);

    const notifTrigger = triggers.find(
      (t) =>
        t.tableName === "notifications" &&
        t.triggerName === "trg_guard_notification_recipient_update"
    );
    expect(notifTrigger).toBeDefined();
    expect(notifTrigger!.timing).toBe("BEFORE");
    expect(notifTrigger!.events.has("UPDATE")).toBe(true);
    expect(notifTrigger!.functionName).toBe("guard_notification_recipient_update");

    const guardBody = extractFunctionBlock(
      migrationsByName.get("0007_weather_penalties_notifications.sql") ?? "",
      "guard_notification_recipient_update"
    );
    expect(guardBody).toContain("request.jwt.claim.role");
    for (const guardedCol of [
      "project_id",
      "milestone_id",
      "event_type",
      "recipient_user_id",
      "recipient_email",
      "subject",
      "payload",
      "delivery_status",
      "attempt_count",
      "provider_message_id",
      "last_error",
      "dedupe_key",
    ]) {
      expect(guardBody).toMatch(
        new RegExp(`NEW\\.${guardedCol}\\s+IS DISTINCT FROM\\s+OLD\\.${guardedCol}`, "i")
      );
    }
    expect(guardBody).toContain("RAISE EXCEPTION");
  });

  it("enforces scoped 0006 review_milestone_atomic row-lock order, stale-attempt guards, and self-approval policy", () => {
    const migration6 = migrationsByName.get("0006_manager_review_locking_and_helpers.sql") ?? "";
    const fnBody = extractFunctionBlock(migration6, "review_milestone_atomic");
    expect(fnBody).toMatch(/SECURITY DEFINER[\s\S]*?SET search_path = public/i);

    const milestoneLock = fnBody.search(/FROM public\.milestones[\s\S]*?FOR UPDATE;/i);
    const idemLock = fnBody.search(/FROM public\.idempotency_keys[\s\S]*?FOR UPDATE;/i);
    const subLock = fnBody.search(/FROM public\.submissions[\s\S]*?FOR UPDATE;/i);
    expect(milestoneLock).toBeGreaterThan(-1);
    expect(idemLock).toBeGreaterThan(milestoneLock);
    expect(subLock).toBeGreaterThan(idemLock);

    expect(fnBody).toMatch(/v_submission\.review_status\s*<>\s*'pending_review'[\s\S]*?SUBMISSION_NOT_PENDING/);
    expect(fnBody).toMatch(/v_old_status\s*<>\s*'submitted'[\s\S]*?INVALID_STATE_TRANSITION/);
    expect(fnBody).toMatch(/COALESCE\(v_policy\.allow_manager_self_approval,\s*FALSE\)\s*=\s*FALSE[\s\S]*?SELF_APPROVAL_FORBIDDEN/);
  });

  it("chronologically revokes legacy get_client_approved_evidence(UUID) in 0009 and locks 0006-0008 RPCs to service_role", () => {
    const effectivePrivileges = evaluateFunctionPrivilegesChronologically(allMigrationsList);

    // Legacy 0002 RPC must end migration sequence 0001-0009 with zero effective PUBLIC, authenticated, or anon execution
    const legacyClientKey = "get_client_approved_evidence(UUID)";
    const legacyState = effectivePrivileges.get(legacyClientKey);
    expect(legacyState).toBeDefined();
    expect(legacyState!.revokedFromPublic).toBe(true);
    expect(canExecuteFunction(legacyState, "public")).toBe(false);
    expect(canExecuteFunction(legacyState, "authenticated")).toBe(false);
    expect(canExecuteFunction(legacyState, "anon")).toBe(false);

    // Every SECURITY DEFINER RPC in 0006-0008 must declare SET search_path = public and permit service_role only
    const serviceOnly0006To0008: Array<[string, string, string]> = [
      [
        "0006_manager_review_locking_and_helpers.sql",
        "review_milestone_atomic",
        "review_milestone_atomic(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT)",
      ],
      [
        "0006_manager_review_locking_and_helpers.sql",
        "get_submission_coordinates",
        "get_submission_coordinates(UUID)",
      ],
      [
        "0007_weather_penalties_notifications.sql",
        "get_site_weather_target",
        "get_site_weather_target(UUID)",
      ],
      [
        "0007_weather_penalties_notifications.sql",
        "upsert_penalty_assessment_atomic",
        "upsert_penalty_assessment_atomic(UUID, UUID, BOOLEAN, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC, TEXT, NUMERIC, JSONB, BOOLEAN)",
      ],
      [
        "0007_weather_penalties_notifications.sql",
        "override_penalty_atomic",
        "override_penalty_atomic(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT)",
      ],
      [
        "0008_client_portal_privacy_rpcs.sql",
        "get_client_approved_evidence_records",
        "get_client_approved_evidence_records(UUID, UUID)",
      ],
      [
        "0008_client_portal_privacy_rpcs.sql",
        "get_client_single_approved_evidence",
        "get_client_single_approved_evidence(UUID, UUID)",
      ],
    ];

    for (const [migName, fnName, signatureKey] of serviceOnly0006To0008) {
      const fnBody = extractFunctionBlock(migrationsByName.get(migName) ?? "", fnName);
      expect(fnBody, `Missing ${fnName} in ${migName}`).not.toBe("");
      expect(fnBody).toMatch(/SECURITY DEFINER[\s\S]*?SET search_path = public/i);

      const privs = effectivePrivileges.get(signatureKey);
      expect(privs, `Missing privilege tracking for ${signatureKey}`).toBeDefined();
      expect(privs!.revokedFromPublic).toBe(true);
      expect(canExecuteFunction(privs, "public")).toBe(false);
      expect(canExecuteFunction(privs, "authenticated")).toBe(false);
      expect(canExecuteFunction(privs, "anon")).toBe(false);
      expect(canExecuteFunction(privs, "service_role")).toBe(true);
    }

    // Extract 0008 client privacy RPC bodies cleanly to assert approved-only filters inside the actual function bodies
    const m8Sql = migrationsByName.get("0008_client_portal_privacy_rpcs.sql") ?? "";
    for (const clientFn of [
      "get_client_approved_evidence_records",
      "get_client_single_approved_evidence",
    ]) {
      const body = extractFunctionBlock(m8Sql, clientFn);
      expect(body).toContain("m.status = 'approved'");
      expect(body).toContain("s.review_status = 'approved'");
      expect(body).toContain("ARRAY['client', 'manager']");
    }
  });

  it("handles custom dollar-quote tags and catches intentional privilege, policy, trigger, and lock regressions in mutated fixtures", () => {
    // 1. Custom $fn$ dollar-quote extraction must preserve nested $inner$ blocks and post-body SET search_path
    const customDollarSql = `
      CREATE OR REPLACE FUNCTION public.custom_tagged_rpc(p_id UUID)
      RETURNS VOID
      LANGUAGE plpgsql
      SECURITY DEFINER
      AS $fn$
      BEGIN
        EXECUTE $inner$SELECT 'nested;REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM PUBLIC;' $inner$;
      END;
      $fn$
      SET search_path = public;
    `;
    const extractedCustom = extractFunctionBlock(customDollarSql, "custom_tagged_rpc");
    expect(extractedCustom).toContain("EXECUTE $inner$");
    expect(extractedCustom).toContain("SET search_path = public;");

    // 2. Masked top-level parser ignores GRANT/REVOKE text trapped inside dollar-quoted strings
    const spoofedRevokeInsideBody = evaluateFunctionPrivilegesChronologically([
      ...allMigrationsList.slice(0, 8),
      {
        name: "0009_fake_in_body.sql",
        sql: `CREATE OR REPLACE FUNCTION public.noop() RETURNS VOID LANGUAGE plpgsql AS $x$ BEGIN PERFORM 'REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM authenticated;'; END; $x$;`,
      },
    ]);
    expect(
      canExecuteFunction(
        spoofedRevokeInsideBody.get("get_client_approved_evidence(UUID)"),
        "authenticated"
      )
    ).toBe(true);

    // 3. Re-granting TO PUBLIC or TO authenticated after 0009 must fail client-exclusion check
    const regrantedToPublic = evaluateFunctionPrivilegesChronologically([
      ...allMigrationsList,
      {
        name: "0010_reopen_public.sql",
        sql: "GRANT EXECUTE ON FUNCTION public.get_client_approved_evidence(p_project_id UUID) TO PUBLIC;",
      },
    ]);
    const reopenedState = regrantedToPublic.get("get_client_approved_evidence(UUID)");
    expect(canExecuteFunction(reopenedState, "anon")).toBe(true);
    expect(canExecuteFunction(reopenedState, "authenticated")).toBe(true);

    // 4. Unquoted default CREATE POLICY omitting FOR/TO defaults safely to ALL/public and fails SELECT-only check
    const mutatedPolicies = parsePoliciesForMigrations([
      ...allMigrationsList,
      {
        name: "0010_unsafe_history_policy.sql",
        sql: "CREATE POLICY bad_unquoted ON public.milestone_status_history USING (true);",
      },
    ]);
    const unsafeHistoryPol = mutatedPolicies.find((p) => p.policyName === "bad_unquoted");
    expect(unsafeHistoryPol).toMatchObject({
      tableName: "milestone_status_history",
      command: "ALL",
      targetRoles: ["public"],
    });

    // 5. Dropping an audit immutability trigger later in sequence removes it from active chronological triggers
    const droppedTrigger = parseTriggersForMigrations([
      ...allMigrationsList,
      {
        name: "0010_drop_audit_trigger.sql",
        sql: "DROP TRIGGER IF EXISTS trg_prevent_penalty_history_mutation ON public.penalty_assessment_history;",
      },
    ]);
    expect(
      droppedTrigger.find((t) => t.triggerName === "trg_prevent_penalty_history_mutation")
    ).toBeUndefined();

    // 6. Reverse event order and CREATE OR REPLACE TRIGGER ... EXECUTE PROCEDURE variants still parse cleanly
    const legacySyntaxTrigger = parseTriggersForMigrations([
      {
        name: "0010_alt_trigger.sql",
        sql: "CREATE OR REPLACE TRIGGER trg_alt BEFORE DELETE OR UPDATE OF reason ON public.milestone_status_history FOR EACH ROW WHEN (OLD.id IS NOT NULL) EXECUTE PROCEDURE public.prevent_milestone_history_mutation();",
      },
    ]);
    expect(legacySyntaxTrigger).toHaveLength(1);
    expect(legacySyntaxTrigger[0].events.has("UPDATE")).toBe(true);
    expect(legacySyntaxTrigger[0].events.has("DELETE")).toBe(true);
  });

  it("includes Supabase extensions schema in SET search_path for all PostGIS functions across 0001-0007", () => {
    const postgisFunctions: Array<[string, string]> = [
      ["0001_core_schema_and_rls.sql", "log_site_coordinate_change"],
      ["0002_rpc_locking_geofence_phash.sql", "compute_site_distance_meters"],
      ["0003_site_helpers_and_views.sql", "get_project_sites"],
      ["0003_site_helpers_and_views.sql", "create_site_with_point"],
      ["0003_site_helpers_and_views.sql", "update_site_with_point"],
      ["0004_worker_submission_rpc.sql", "create_submission_atomic"],
      ["0004_worker_submission_rpc.sql", "get_worker_assigned_milestones"],
      ["0005_duplicate_detection_race_safety.sql", "create_submission_atomic"],
      ["0006_manager_review_locking_and_helpers.sql", "get_submission_coordinates"],
      ["0007_weather_penalties_notifications.sql", "get_site_weather_target"],
    ];

    for (const [migName, fnName] of postgisFunctions) {
      const fnBody = extractFunctionBlock(migrationsByName.get(migName) ?? "", fnName);
      expect(fnBody, `Missing ${fnName} in ${migName}`).not.toBe("");
      expect(fnBody).toMatch(/SET search_path = public, extensions\b/i);
      expect(fnBody).not.toMatch(/\bpg_temp\b/i);
    }
  });
});
