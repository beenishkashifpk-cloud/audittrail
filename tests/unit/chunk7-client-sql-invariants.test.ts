import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration8 = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/0008_client_portal_privacy_rpcs.sql"
  ),
  "utf8"
);

const clientPortalServer = fs.readFileSync(
  path.resolve(process.cwd(), "lib/server/client-portal.ts"),
  "utf8"
);

const clientDashboard = fs.readFileSync(
  path.resolve(process.cwd(), "components/client/client-dashboard-client.tsx"),
  "utf8"
);

const clientGallery = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "components/client/client-evidence-gallery-client.tsx"
  ),
  "utf8"
);

const clientDetail = fs.readFileSync(
  path.resolve(
    process.cwd(),
    "components/client/client-evidence-detail-client.tsx"
  ),
  "utf8"
);

describe("Chunk 7 (Rida): Client Portal SQL Privacy & Zero-Mutation Invariants", () => {
  it("filters exclusively for approved milestones & approved submissions inside Migration 0008 RPCs", () => {
    expect(migration8).toContain(
      "CREATE OR REPLACE FUNCTION public.get_client_approved_evidence_records"
    );
    expect(migration8).toContain(
      "CREATE OR REPLACE FUNCTION public.get_client_single_approved_evidence"
    );
    expect(migration8).toContain("m.status = 'approved'");
    expect(migration8).toContain("s.review_status = 'approved'");
    expect(migration8).toContain("m.approved_submission_id = s.id");
  });

  it("masks worker GPS coordinates and duplicate flags unless policy flags explicitly allow them", () => {
    expect(migration8).toContain(
      "CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.location_status ELSE NULL END"
    );
    expect(migration8).toContain(
      "CASE WHEN COALESCE(v_policy.client_can_view_gps, FALSE) THEN s.distance_from_site_meters ELSE NULL END"
    );
    expect(migration8).toContain(
      "CASE WHEN COALESCE(v_policy.client_can_view_duplicate_flags, FALSE) THEN s.duplicate_status ELSE NULL END"
    );
  });

  it("restricts Client RPC execution to service_role and verifies client/manager membership", () => {
    expect(migration8).toContain(
      "REVOKE ALL ON FUNCTION public.get_client_approved_evidence_records(UUID, UUID) FROM PUBLIC;"
    );
    expect(migration8).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_client_approved_evidence_records(UUID, UUID) TO service_role;"
    );
    expect(migration8).toContain(
      "REVOKE ALL ON FUNCTION public.get_client_single_approved_evidence(UUID, UUID) FROM PUBLIC;"
    );
    expect(migration8).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_client_single_approved_evidence(UUID, UUID) TO service_role;"
    );
    expect(migration8).toContain("ARRAY['client', 'manager']");
  });

  it("keeps service-role signing strictly server-only and keeps client UI components purely read-only", () => {
    expect(clientPortalServer).toContain('import "server-only"');
    expect(clientPortalServer).toContain("CLIENT_SIGNED_URL_TTL_SECONDS = 120");
    expect(clientPortalServer).toContain("verifyProjectRole");

    for (const uiSource of [clientDashboard, clientGallery, clientDetail]) {
      expect(uiSource).not.toContain("createAdminSupabaseClient");
      expect(uiSource).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(uiSource).not.toContain("storage_path");
      expect(uiSource).not.toContain("/decision");
      expect(uiSource).not.toContain("/worker/submissions");
    }
  });
});
