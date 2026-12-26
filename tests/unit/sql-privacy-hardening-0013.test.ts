import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockVerifyProjectRole = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
  verifyProjectRole: (...args: unknown[]) => mockVerifyProjectRole(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import { GET as listProjectsRoute } from "@/app/api/projects/route";
import { GET as getProjectRoute } from "@/app/api/projects/[projectId]/route";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const migrations = migrationFiles.map((name) => ({
  name,
  sql: fs.readFileSync(path.join(migrationsDir, name), "utf8"),
}));

const m3Sql =
  migrations.find((m) => m.name === "0003_site_helpers_and_views.sql")?.sql ?? "";
const m13Sql =
  migrations.find(
    (m) => m.name === "0013_database_level_privacy_hardening.sql"
  )?.sql ?? "";

function stripComments(sql: string): string {
  return sql.replace(/('(?:''|[^'])*')|--[^\r\n]*|\/\*[\s\S]*?\*\//g, (m, str) =>
    str ? m : " "
  );
}

function maskDollarBodies(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") {
          j += 1;
          break;
        } else j += 1;
      }
      out += sql.slice(i, j);
      i = j;
      continue;
    }
    if (sql[i] === "$") {
      const m = sql.slice(i).match(/^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (m) {
        const tag = m[0];
        const close = sql.indexOf(tag, i + tag.length);
        if (close !== -1) {
          out += `${tag}/*body*/${tag}`;
          i = close + tag.length;
          continue;
        }
      }
    }
    out += sql[i];
    i += 1;
  }
  return out;
}

function extractFunctionBlock(sql: string, fnName: string): string {
  const clean = stripComments(sql);
  const re = new RegExp(
    `CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fnName}\\s*\\(`,
    "i"
  );
  const match = re.exec(clean);
  if (!match) return "";
  let i = match.index;
  let depth = 0;
  let afterParams = -1;
  while (i < clean.length) {
    if (clean[i] === "(") depth += 1;
    else if (clean[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        afterParams = i + 1;
        break;
      }
    }
    i += 1;
  }
  if (afterParams === -1) return "";
  const rest = clean.slice(afterParams);
  const dollar = rest.match(/\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
  if (!dollar || dollar.index === undefined) return "";
  const tag = dollar[0];
  const open = afterParams + dollar.index;
  const close = clean.indexOf(tag, open + tag.length);
  if (close === -1) return "";
  const semi = clean.indexOf(";", close + tag.length);
  return semi === -1 ? clean.slice(match.index) : clean.slice(match.index, semi + 1);
}

function extractReturnsTable(block: string): string {
  const m = block.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i);
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

type ActivePolicy = {
  table: string;
  name: string;
  command: string;
  roles: string[];
  usingClause: string;
};

function parseActivePolicies(docs: Array<{ name: string; sql: string }>): ActivePolicy[] {
  let active: ActivePolicy[] = [];
  for (const { sql } of docs) {
    const cleanTop = maskDollarBodies(stripComments(sql));
    for (const stmt of cleanTop.split(";")) {
      const drop = stmt.match(
        /^\s*DROP POLICY(?:\s+IF EXISTS)?\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)\s*$/i
      );
      if (drop) {
        const name = (drop[1] ?? drop[2]).toLowerCase();
        const tbl = drop[3].toLowerCase();
        active = active.filter(
          (p) => !(p.table === tbl && p.name.toLowerCase() === name)
        );
        continue;
      }
      const create = stmt.match(
        /^\s*CREATE POLICY\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)(?:\s+AS\s+(?:PERMISSIVE|RESTRICTIVE))?(?:\s+FOR\s+(ALL|SELECT|INSERT|UPDATE|DELETE))?(?:\s+TO\s+([a-zA-Z0-9_,\s]+?))?\s+([\s\S]+)$/i
      );
      if (create) {
        active.push({
          name: create[1] ?? create[2],
          table: create[3].toLowerCase(),
          command: (create[4] ?? "ALL").toUpperCase(),
          roles: (create[5] ?? "public")
            .split(",")
            .map((r) => r.trim().toLowerCase())
            .filter(Boolean),
          usingClause: create[6].replace(/\s+/g, " ").trim(),
        });
      }
    }
  }
  return active;
}

type FnAcl = { revokedPublic: boolean; grants: Set<string> };

function evaluateFnAcls(docs: Array<{ name: string; sql: string }>): Map<string, FnAcl> {
  const map = new Map<string, FnAcl>();
  for (const { sql } of docs) {
    const cleanTop = maskDollarBodies(stripComments(sql));
    for (const stmt of cleanTop.split(";")) {
      const create = stmt.match(
        /^\s*CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([^)]*)\)/i
      );
      if (create) {
        const fn = create[1].toLowerCase();
        if (!map.has(fn)) {
          map.set(fn, { revokedPublic: false, grants: new Set(["public"]) });
        }
        continue;
      }
      const revoke = stmt.match(
        /^\s*REVOKE\s+(?:ALL|EXECUTE)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([^)]*\)\s+FROM\s+(.+)$/i
      );
      if (revoke) {
        const fn = revoke[1].toLowerCase();
        const st = map.get(fn) ?? {
          revokedPublic: false,
          grants: new Set(["public"]),
        };
        for (const r of revoke[2].split(",").map((x) => x.trim().toLowerCase())) {
          if (r === "public") {
            st.revokedPublic = true;
            st.grants.delete("public");
          } else {
            st.grants.delete(r);
          }
        }
        map.set(fn, st);
        continue;
      }
      const grant = stmt.match(
        /^\s*GRANT\s+(?:EXECUTE|ALL)\s+ON FUNCTION\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([^)]*\)\s+TO\s+(.+)$/i
      );
      if (grant) {
        const fn = grant[1].toLowerCase();
        const st = map.get(fn) ?? {
          revokedPublic: false,
          grants: new Set(["public"]),
        };
        for (const r of grant[2].split(",").map((x) => x.trim().toLowerCase())) {
          if (r === "public") {
            st.revokedPublic = false;
            st.grants.add("public");
          } else {
            st.grants.add(r);
          }
        }
        map.set(fn, st);
      }
    }
  }
  return map;
}

function allowed(st: FnAcl | undefined, role: string): boolean {
  if (!st) return false;
  return st.grants.has(role) || st.grants.has("public") || !st.revokedPublic;
}

const PROJ_A = "11111111-1111-4111-8111-111111111111";
const PROJ_B = "22222222-2222-4222-8222-222222222222";
const PROJ_C = "33333333-3333-4333-8333-333333333333";
const USER_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("Migration 0013: Database-Level Privacy Hardening (Static SQL & Route Scopes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("contains zero destructive DDL, zero new tables, zero pg_temp, and zero storage.objects policies", () => {
    expect(m13Sql).not.toBe("");
    const clean = stripComments(m13Sql);
    expect(clean).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(clean).not.toMatch(/\bTRUNCATE\b/i);
    expect(clean).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(clean).not.toMatch(/\bCREATE\s+TABLE\b/i);
    expect(clean).not.toMatch(/\bpg_temp\b/i);
    expect(clean).not.toMatch(/ON\s+storage\.objects\b/i);
  });

  it("tightens base-table SELECT policies on milestones, sites, and project_policies chronologically", () => {
    const policies = parseActivePolicies(migrations);

    const milestoneSelect = policies.filter(
      (p) => p.table === "milestones" && p.command === "SELECT"
    );
    expect(milestoneSelect).toHaveLength(1);
    expect(milestoneSelect[0].name).toBe("milestones_select_scoped");
    expect(milestoneSelect[0].roles).toEqual(["authenticated"]);
    expect(milestoneSelect[0].usingClause).toContain("ARRAY['manager']");
    expect(milestoneSelect[0].usingClause).toContain("is_assigned_worker(id, auth.uid())");
    expect(milestoneSelect[0].usingClause.toLowerCase()).not.toContain("'client'");

    const sitesSelect = policies.filter(
      (p) => p.table === "sites" && p.command === "SELECT"
    );
    expect(sitesSelect).toHaveLength(1);
    expect(sitesSelect[0].name).toBe("sites_select_members");
    expect(sitesSelect[0].roles).toEqual(["authenticated"]);
    expect(sitesSelect[0].usingClause).toContain("ARRAY['manager', 'worker']");
    expect(sitesSelect[0].usingClause.toLowerCase()).not.toContain("is_project_member");
    expect(sitesSelect[0].usingClause.toLowerCase()).not.toContain("'client'");

    const policiesSelect = policies.filter(
      (p) => p.table === "project_policies" && p.command === "SELECT"
    );
    expect(policiesSelect).toHaveLength(1);
    expect(policiesSelect[0].name).toBe("project_policies_select_members");
    expect(policiesSelect[0].roles).toEqual(["authenticated"]);
    expect(policiesSelect[0].usingClause).toContain("ARRAY['manager']");
    expect(policiesSelect[0].usingClause.toLowerCase()).not.toContain("is_project_member");
    expect(policiesSelect[0].usingClause.toLowerCase()).not.toContain("'client'");
    expect(policiesSelect[0].usingClause.toLowerCase()).not.toContain("'worker'");
  });

  it("hardens get_project_sites in place with exact 0003 signature, GPS policy masking, and least-privilege grants", () => {
    const fn3 = extractFunctionBlock(m3Sql, "get_project_sites");
    const fn13 = extractFunctionBlock(m13Sql, "get_project_sites");
    expect(fn13).not.toBe("");
    expect(extractReturnsTable(fn13)).toBe(extractReturnsTable(fn3));
    expect(fn13).toMatch(/STABLE[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public, extensions\b/i);
    expect(fn13).toContain("v_is_manager_or_worker");
    expect(fn13).toContain("v_client_can_view_gps");
    expect(fn13).toContain("WHEN v_is_manager_or_worker THEN s.notes");
    expect(fn13).toContain("WHEN v_is_manager_or_worker THEN s.created_by");
    expect(fn13).toContain("WHEN v_is_manager_or_worker OR v_client_can_view_gps");
    expect(fn13).toMatch(/ST_Y\(s\.location::geometry\)/i);
    expect(fn13).toMatch(/ST_X\(s\.location::geometry\)/i);

    const acls = evaluateFnAcls(migrations);
    const st = acls.get("get_project_sites");
    expect(allowed(st, "public")).toBe(false);
    expect(allowed(st, "anon")).toBe(false);
    expect(allowed(st, "authenticated")).toBe(true);
    expect(allowed(st, "service_role")).toBe(true);
  });

  it("adds physically column-scoped RPCs for client milestones, client policies, and worker policies", () => {
    const mileRpc = extractFunctionBlock(m13Sql, "get_client_project_milestones");
    const mileCols = extractReturnsTable(mileRpc);
    expect(mileRpc).toMatch(/STABLE[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public\b/i);
    expect(mileRpc).toContain("ARRAY['client', 'manager']");
    expect(mileRpc).toContain("WHEN m.status = 'approved' THEN 'approved'::TEXT");
    expect(mileRpc).toContain("ELSE 'pending'::TEXT");
    expect(mileRpc).toContain("WHEN m.status = 'approved' THEN m.approved_submission_id");
    expect(mileRpc).toContain("WHEN m.status = 'approved' THEN m.reviewed_at");
    for (const forbidden of ["review_notes", "reviewed_by", "submission_count", "created_by"]) {
      expect(mileCols).not.toContain(forbidden);
    }

    const clientPolRpc = extractFunctionBlock(m13Sql, "get_client_project_policies");
    const clientPolCols = extractReturnsTable(clientPolRpc);
    expect(clientPolRpc).toMatch(/STABLE[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public\b/i);
    expect(clientPolRpc).toContain("ARRAY['client', 'manager']");
    expect(clientPolCols).toContain("client_can_view_gps");
    expect(clientPolCols).toContain("client_can_view_duplicate_flags");
    expect(clientPolCols).toContain("client_can_view_penalties");
    for (const forbidden of [
      "phash_hamming_threshold",
      "duplicate_check_scope",
      "allow_manager_self_approval",
      "penalty_rate_per_day",
      "penalty_max_cap",
      "rain_threshold_mm",
    ]) {
      expect(clientPolCols).not.toContain(forbidden);
    }

    const workerPolRpc = extractFunctionBlock(m13Sql, "get_worker_project_policy");
    const workerPolCols = extractReturnsTable(workerPolRpc);
    expect(workerPolRpc).toMatch(/STABLE[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public\b/i);
    expect(workerPolRpc).toContain("ARRAY['worker', 'manager']");
    expect(workerPolCols).toContain("max_resubmissions");
    expect(workerPolCols).toContain("max_acceptable_gps_accuracy_meters");
    expect(workerPolCols).toContain("gps_borderline_band_meters");
    for (const forbidden of [
      "phash_hamming_threshold",
      "duplicate_check_scope",
      "allow_manager_self_approval",
      "penalty_rate_per_day",
    ]) {
      expect(workerPolCols).not.toContain(forbidden);
    }

    const acls = evaluateFnAcls(migrations);
    for (const fn of [
      "get_client_project_milestones",
      "get_client_project_policies",
      "get_worker_project_policy",
    ]) {
      const st = acls.get(fn);
      expect(allowed(st, "public"), fn).toBe(false);
      expect(allowed(st, "anon"), fn).toBe(false);
      expect(allowed(st, "authenticated"), fn).toBe(true);
      expect(allowed(st, "service_role"), fn).toBe(true);
    }
  });

  it("detects regressions if client access is re-added to milestones or anon execute is granted", () => {
    const mutatedPolicies = parseActivePolicies([
      ...migrations,
      {
        name: "0014_regress.sql",
        sql: `
          DROP POLICY IF EXISTS "milestones_select_scoped" ON public.milestones;
          CREATE POLICY "milestones_select_scoped"
            ON public.milestones FOR SELECT TO authenticated
            USING (public.has_project_role(project_id, auth.uid(), ARRAY['manager', 'client']));
        `,
      },
    ]);
    const ms = mutatedPolicies.find((p) => p.name === "milestones_select_scoped");
    expect(ms?.usingClause).toContain("'client'");

    const mutatedAcls = evaluateFnAcls([
      ...migrations,
      {
        name: "0014_regress_acl.sql",
        sql: "GRANT EXECUTE ON FUNCTION public.get_client_project_milestones(UUID) TO anon;",
      },
    ]);
    expect(allowed(mutatedAcls.get("get_client_project_milestones"), "anon")).toBe(true);
  });

  it("splits mixed-role GET /api/projects queries so client projects use 0013 RPCs and fail closed on RPC error", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: USER_1,
      email: "mixed@audittrail.example",
      profile: null,
    });

    const inCalls: Array<{ table: string; ids: string[] }> = [];
    const buildQuery = (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = vi.fn(() => q);
      q.eq = vi.fn(() => q);
      q.order = vi.fn(async () => ({
        data:
          table === "projects"
            ? [
                { id: PROJ_A, name: "Mgr Proj", status: "active" },
                { id: PROJ_B, name: "Wrk Proj", status: "active" },
                { id: PROJ_C, name: "Cli Proj", status: "active" },
              ]
            : [],
        error: null,
      }));
      q.in = vi.fn((col: string, ids: string[]) => {
        if (col === "project_id") inCalls.push({ table, ids });
        if (table === "projects") return q;
        if (table === "sites") {
          return Promise.resolve({
            data: [{ id: "s1", project_id: PROJ_A }],
            error: null,
          });
        }
        if (table === "milestones") {
          return Promise.resolve({
            data: [
              { id: "m1", project_id: PROJ_A, status: "rejected" },
              { id: "m2", project_id: PROJ_B, status: "submitted" },
            ],
            error: null,
          });
        }
        return Promise.resolve({ data: [], error: null });
      });
      q.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({
          data:
            table === "project_members"
              ? [
                  { project_id: PROJ_A, role: "manager" },
                  { project_id: PROJ_B, role: "worker" },
                  { project_id: PROJ_C, role: "client" },
                ]
              : [],
          error: null,
        }).then(resolve);
      return q;
    };

    const rpcSpy = vi.fn(
      async (
        fn: string,
        args: { p_project_id: string }
      ): Promise<{ data: unknown; error: { message: string } | null }> => {
      expect(args.p_project_id).toBe(PROJ_C);
      if (fn === "get_project_sites") {
        return { data: [{ id: "s-cli", project_id: PROJ_C }], error: null };
      }
      if (fn === "get_client_project_milestones") {
        return {
          data: [
            { id: "m-c1", project_id: PROJ_C, status: "approved" },
            { id: "m-c2", project_id: PROJ_C, status: "pending" },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    mockCreateServerSupabaseClient.mockResolvedValue({
      from: vi.fn((table: string) => buildQuery(table)),
      rpc: rpcSpy,
    });

    const res = await listProjectsRoute();
    expect(res.status).toBe(200);
    const json = await res.json();
    // Base-table queries for sites/milestones must exclude client-role project PROJ_C
    expect(inCalls.find((c) => c.table === "sites")?.ids).toEqual([PROJ_A, PROJ_B]);
    expect(inCalls.find((c) => c.table === "milestones")?.ids).toEqual([PROJ_A, PROJ_B]);
    const cliProj = json.data.find((p: { id: string }) => p.id === PROJ_C);
    expect(cliProj.siteCount).toBe(1);
    expect(cliProj.milestones).toEqual({
      total: 2,
      approved: 1,
      submitted: 0,
      rejected: 0,
      pending: 1,
    });

    // RPC error must fail closed with sanitized 500
    rpcSpy.mockResolvedValueOnce({
      data: null,
      error: { message: "permission denied for function get_project_sites" },
    });
    const failRes = await listProjectsRoute();
    expect(failRes.status).toBe(500);
    const failText = await failRes.text();
    expect(failText).not.toContain("permission denied");
  });

  it("preserves allowed client GPS when enabled (without notes/created_by) and fails closed on RPC errors", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: USER_1,
      email: "client@audittrail.example",
      profile: null,
    });
    mockVerifyProjectRole.mockResolvedValue("client");

    const buildQuery = (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = vi.fn(() => q);
      q.eq = vi.fn(() => q);
      q.order = vi.fn(async () => ({ data: [], error: null }));
      q.single = vi.fn(async () => ({
        data: table === "projects" ? { id: PROJ_C, name: "GPS Allowed", status: "active" } : null,
        error: null,
      }));
      q.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve);
      return q;
    };

    const rpcSpy = vi.fn(
      async (
        fn: string
      ): Promise<{ data: unknown; error: { message: string } | null }> => {
      if (fn === "get_client_project_policies") {
        return {
          data: [
            {
              project_id: PROJ_C,
              client_can_view_gps: true,
              client_can_view_duplicate_flags: false,
              client_can_view_penalties: false,
            },
          ],
          error: null,
        };
      }
      if (fn === "get_project_sites") {
        return {
          data: [
            {
              id: "site-c",
              project_id: PROJ_C,
              name: "North Array",
              address: "Plot 4",
              notes: "should-be-masked",
              latitude: 33.68,
              longitude: 73.04,
              radius_meters: 120,
              timezone: "Asia/Karachi",
              created_by: "mgr-uuid",
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    });

    mockCreateServerSupabaseClient.mockResolvedValue({
      from: vi.fn((table: string) => buildQuery(table)),
      rpc: rpcSpy,
    });

    const okRes = await getProjectRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_C}`),
      { params: Promise.resolve({ projectId: PROJ_C }) }
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data.sites[0].latitude).toBe(33.68);
    expect(okJson.data.sites[0].longitude).toBe(73.04);
    expect(okJson.data.sites[0].radius_meters).toBe(120);
    expect(okJson.data.sites[0]).not.toHaveProperty("notes");
    expect(okJson.data.sites[0]).not.toHaveProperty("created_by");

    // Simulate worker RPC error -> fail closed with 500 without leaking raw error
    mockVerifyProjectRole.mockResolvedValue("worker");
    rpcSpy.mockResolvedValueOnce({
      data: null,
      error: { message: "ERROR: relation public.project_policies secret detail" },
    });
    const failRes = await getProjectRoute(
      new Request(`http://localhost:3000/api/projects/${PROJ_C}`),
      { params: Promise.resolve({ projectId: PROJ_C }) }
    );
    expect(failRes.status).toBe(500);
    expect(await failRes.text()).not.toContain("secret detail");
  });
});
