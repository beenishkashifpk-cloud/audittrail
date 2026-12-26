import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function walkFiles(dirRelative: string, extPattern: RegExp): string[] {
  const startDir = path.resolve(repoRoot, dirRelative);
  if (!fs.existsSync(startDir)) return [];
  const results: string[] = [];

  function walk(currentDir: string) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (extPattern.test(entry.name)) {
        results.push(path.relative(repoRoot, fullPath).replace(/\\/g, "/"));
      }
    }
  }

  walk(startDir);
  return results.sort();
}

describe("Chunk 8: Cross-Role Security Matrix, RLS Coverage & Merge Integrity", () => {
  it("gates every non-public API route with server-side authentication", () => {
    const apiRoutes = walkFiles("app/api", /^route\.ts$/);
    expect(apiRoutes.length).toBeGreaterThanOrEqual(24);

    const publicOrSessionRoutes = new Set([
      "app/api/health/route.ts",
      "app/api/auth/signout/route.ts",
    ]);

    for (const routeFile of apiRoutes) {
      const source = fs.readFileSync(path.resolve(repoRoot, routeFile), "utf8");
      if (routeFile === "app/api/health/route.ts") {
        expect(source).toContain("export async function GET");
        expect(source).not.toContain("createAdminSupabaseClient");
        continue;
      }
      if (publicOrSessionRoutes.has(routeFile)) {
        expect(source).toContain("createServerSupabaseClient");
        continue;
      }
      expect(
        source,
        `${routeFile} must authenticate requests on the server via getAuthenticatedContext()`
      ).toContain("getAuthenticatedContext");
    }
  });

  it("keeps client API routes strictly read-only (GET only)", () => {
    const clientApiRoutes = walkFiles("app/api/client", /^route\.ts$/);
    expect(clientApiRoutes.length).toBe(3);

    for (const routeFile of clientApiRoutes) {
      const source = fs.readFileSync(path.resolve(repoRoot, routeFile), "utf8");
      expect(source).toContain("export async function GET");
      expect(source).not.toMatch(
        /export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/
      );
    }
  });

  it("never exposes service-role keys, admin clients, raw storage_path, or unsafe DOM sinks in client components", () => {
    const sourceFiles = [
      ...walkFiles("app", /\.(ts|tsx)$/),
      ...walkFiles("components", /\.(ts|tsx)$/),
      ...walkFiles("lib", /\.(ts|tsx)$/),
    ];

    const clientFiles = sourceFiles.filter((relPath) => {
      const content = fs.readFileSync(path.resolve(repoRoot, relPath), "utf8").trimStart();
      return content.startsWith('"use client"') || content.startsWith("'use client'");
    });

    expect(clientFiles.length).toBeGreaterThan(0);

    for (const clientFile of clientFiles) {
      const content = fs.readFileSync(path.resolve(repoRoot, clientFile), "utf8");
      expect(content, `${clientFile} leaked SUPABASE_SERVICE_ROLE_KEY`).not.toContain(
        "SUPABASE_SERVICE_ROLE_KEY"
      );
      expect(content, `${clientFile} imported admin client`).not.toContain(
        "createAdminSupabaseClient"
      );
      expect(content, `${clientFile} referenced private storage_path`).not.toContain(
        "storage_path"
      );
      expect(content, `${clientFile} used dangerouslySetInnerHTML`).not.toContain(
        "dangerouslySetInnerHTML"
      );
      expect(content, `${clientFile} used eval(`).not.toMatch(/\beval\s*\(/);
    }
  });

  it("enables Row Level Security on every SQL table across migrations 0001-0008 and locks down privileged RPCs", () => {
    const migrationFiles = walkFiles("supabase/migrations", /\.sql$/);
    expect(migrationFiles.length).toBeGreaterThanOrEqual(8);

    const createdTables = new Set<string>();
    const rlsEnabledTables = new Set<string>();
    const allSql = migrationFiles
      .map((f) => fs.readFileSync(path.resolve(repoRoot, f), "utf8"))
      .join("\n\n");

    for (const match of allSql.matchAll(
      /CREATE TABLE(?:\s+IF NOT EXISTS)?\s+(?:public\.)?([a-zA-Z0-9_]+)/g
    )) {
      createdTables.add(match[1]);
    }
    for (const match of allSql.matchAll(
      /ALTER TABLE\s+(?:public\.)?([a-zA-Z0-9_]+)\s+ENABLE ROW LEVEL SECURITY/g
    )) {
      rlsEnabledTables.add(match[1]);
    }

    expect(createdTables.size).toBe(16);
    for (const tableName of createdTables) {
      expect(
        rlsEnabledTables.has(tableName),
        `Table public.${tableName} is missing ENABLE ROW LEVEL SECURITY`
      ).toBe(true);
    }

    const serviceRoleOnlyFunctions = [
      "compute_site_distance_meters",
      "find_similar_phash_submissions",
      "create_submission_atomic",
      "review_milestone_atomic",
      "get_submission_coordinates",
      "get_site_weather_target",
      "upsert_penalty_assessment_atomic",
      "override_penalty_atomic",
      "get_client_approved_evidence_records",
      "get_client_single_approved_evidence",
    ];

    for (const fnName of serviceRoleOnlyFunctions) {
      expect(allSql).toMatch(
        new RegExp(`REVOKE ALL ON FUNCTION public\\.${fnName}\\([\\s\\S]*?FROM PUBLIC;`)
      );
      expect(allSql).toMatch(
        new RegExp(
          `GRANT EXECUTE ON FUNCTION public\\.${fnName}\\([\\s\\S]*?TO service_role;`
        )
      );
    }
  });

  it("preserves both merged Chunk 7 deliverables (Landing Page and Client Portal) alongside role workspaces", () => {
    const requiredRoutes = [
      "app/page.tsx",
      "app/login/page.tsx",
      "app/signup/page.tsx",
      "app/manager/page.tsx",
      "app/manager/reviews/page.tsx",
      "app/manager/reviews/[submissionId]/page.tsx",
      "app/manager/penalties/page.tsx",
      "app/worker/page.tsx",
      "app/client/page.tsx",
      "app/client/evidence/page.tsx",
      "app/client/evidence/[submissionId]/page.tsx",
      "components/marketing/landing-page.tsx",
      "components/client/client-dashboard-client.tsx",
      "components/client/client-evidence-gallery-client.tsx",
      "components/client/client-evidence-detail-client.tsx",
    ];

    for (const route of requiredRoutes) {
      expect(
        fs.existsSync(path.resolve(repoRoot, route)),
        `Missing expected integrated file: ${route}`
      ).toBe(true);
    }
  });
});
