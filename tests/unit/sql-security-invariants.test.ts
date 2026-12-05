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
});
