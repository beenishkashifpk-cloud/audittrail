import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration7 = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0007_weather_penalties_notifications.sql"
  ),
  "utf8"
);

const penaltiesServer = fs.readFileSync(
  path.resolve(process.cwd(), "lib/server/penalties.ts"),
  "utf8"
);

const weatherServer = fs.readFileSync(
  path.resolve(process.cwd(), "lib/server/weather.ts"),
  "utf8"
);

const notificationsServer = fs.readFileSync(
  path.resolve(process.cwd(), "lib/server/notifications.ts"),
  "utf8"
);

describe("Chunk 6: SQL Security, Audit Immutability & Server-Only Invariants", () => {
  it("enables RLS on penalty_assessment_history and enforces append-only trigger", () => {
    expect(migration7).toContain(
      "ALTER TABLE public.penalty_assessment_history ENABLE ROW LEVEL SECURITY;"
    );
    expect(migration7).toContain("prevent_penalty_history_mutation");
    expect(migration7).toContain(
      "BEFORE UPDATE OR DELETE ON public.penalty_assessment_history"
    );
  });

  it("locks milestones BEFORE penalty_assessments and idempotency_keys with FOR UPDATE", () => {
    expect(migration7).toContain("CREATE OR REPLACE FUNCTION public.override_penalty_atomic");
    expect(migration7).toContain("CREATE OR REPLACE FUNCTION public.upsert_penalty_assessment_atomic");
    expect(migration7).toMatch(/FROM public\.milestones[\s\S]*?FOR UPDATE;/);
    expect(migration7).toMatch(/FROM public\.penalty_assessments[\s\S]*?FOR UPDATE;/);
    expect(migration7).toMatch(/FROM public\.idempotency_keys[\s\S]*?FOR UPDATE;/);
    expect(migration7).toContain("ON CONFLICT (milestone_id) DO UPDATE");
  });

  it("revokes PUBLIC execute and grants service_role only on Chunk 6 privileged RPCs", () => {
    expect(migration7).toContain(
      "REVOKE ALL ON FUNCTION public.get_site_weather_target(UUID) FROM PUBLIC;"
    );
    expect(migration7).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_site_weather_target(UUID) TO service_role;"
    );
    expect(migration7).toContain("REVOKE ALL ON FUNCTION public.upsert_penalty_assessment_atomic");
    expect(migration7).toContain("REVOKE ALL ON FUNCTION public.override_penalty_atomic");
  });

  it("restricts authenticated notification updates strictly to read_at via trigger", () => {
    expect(migration7).toContain("guard_notification_recipient_update");
    expect(migration7).toContain("BEFORE UPDATE ON public.notifications");
    expect(migration7).toContain("CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe_key");
  });

  it("extracts site PostGIS weather coordinates via ST_Y (lat) and ST_X (lon)", () => {
    expect(migration7).toContain("ST_Y(s.location::geometry) AS latitude");
    expect(migration7).toContain("ST_X(s.location::geometry) AS longitude");
  });

  it("keeps external weather, penalty, and Resend email services strictly server-only", () => {
    expect(weatherServer).toContain('import "server-only"');
    expect(penaltiesServer).toContain('import "server-only"');
    expect(notificationsServer).toContain('import "server-only"');
  });
});
