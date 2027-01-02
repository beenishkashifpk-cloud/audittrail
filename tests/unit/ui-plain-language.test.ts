import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  apiSafeDatabaseError,
  sanitizeDatabaseError,
} from "@/lib/api/response";
import {
  createSafeDefaultPolicy,
  formatPenaltyRuleFieldLabel,
  getMissingPenaltyRuleFields,
} from "@/lib/domain/state-machine";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

const NORMAL_USER_UI_FILES = [
  "components/marketing/landing-page.tsx",
  "components/auth/auth-portal.tsx",
  "components/settings/settings-client.tsx",
  "components/manager/create-project-modal.tsx",
  "components/manager/review-queue-client.tsx",
  "components/worker/evidence-capture-client.tsx",
  "app/worker/submissions/page.tsx",
  "components/client/client-dashboard-client.tsx",
  "components/client/client-evidence-gallery-client.tsx",
  "components/client/client-evidence-detail-client.tsx",
  "components/ui/badge.tsx",
] as const;

const BANNED_UI_JARGON = [
  "PostGIS",
  "SHA-256",
  "pHash",
  "FOR UPDATE",
  "120s TTL",
  "Managed via Supabase Auth",
  "System account scope",
  "Superseded",
  "schema cache",
] as const;

const SANITIZED_ERROR_PATHS = [
  "app/api/auth/signout/route.ts",
  "app/api/projects/route.ts",
  "app/api/projects/[projectId]/route.ts",
  "app/api/projects/[projectId]/sites/route.ts",
  "app/api/projects/[projectId]/sites/[siteId]/route.ts",
  "app/api/projects/[projectId]/policies/route.ts",
  "app/api/projects/[projectId]/milestones/route.ts",
  "app/api/projects/[projectId]/milestones/[milestoneId]/route.ts",
  "app/api/projects/[projectId]/milestones/[milestoneId]/assignments/route.ts",
  "app/api/projects/[projectId]/members/route.ts",
  "app/api/worker/submissions/route.ts",
  "app/api/profile/route.ts",
  "app/api/notifications/[notificationId]/read/route.ts",
  "lib/server/client-portal.ts",
  "lib/server/notifications.ts",
  "lib/server/penalties.ts",
  "lib/server/reviews.ts",
] as const;

describe("Phase 9 UI plain-language and API error-sanitization invariants", () => {
  it("keeps everyday UI screens free of internal database, cryptographic, and PostgREST jargon", () => {
    for (const file of NORMAL_USER_UI_FILES) {
      const source = readRepoFile(file);
      for (const token of BANNED_UI_JARGON) {
        expect(source, `${file} should not contain "${token}"`).not.toContain(
          token
        );
      }
    }
  });

  it("preserves the approved landing headline, merged features section, and plain-English status badges", () => {
    const landing = readRepoFile("components/marketing/landing-page.tsx");
    const badge = readRepoFile("components/ui/badge.tsx");
    const inspector = readRepoFile(
      "components/manager/evidence-inspector-client.tsx"
    );

    expect(landing).toContain("Proof of work you can actually audit.");
    expect(landing).toContain('id="features"');
    expect(landing).toContain('id="how-it-works"');
    expect(landing).toContain('id="solution"');

    expect(badge).toContain("export function SubmissionReviewStatusPill");
    expect(badge).toContain("Older photo");
    expect(badge).toContain("Same photo used before");
    expect(badge).toContain("Looks like an earlier photo");
    expect(badge).toContain("No repeat found");

    expect(inspector).toContain("Technical Reference Details");
    expect(inspector).not.toContain(
      "(GPS: {detail.telemetry.locationStatus}, duplicate: {detail.integrity.duplicateStatus})"
    );
  });

  it("formats missing penalty rules in plain English without internal snake_case keys", () => {
    const missing = getMissingPenaltyRuleFields(
      createSafeDefaultPolicy("project-1")
    );
    expect(missing.length).toBeGreaterThan(0);

    for (const key of missing) {
      const label = formatPenaltyRuleFieldLabel(key);
      expect(label).not.toBe(key);
      expect(label).not.toContain("_");
    }

    const workspace = readRepoFile(
      "components/manager/project-workspace-client.tsx"
    );
    expect(workspace).toContain("formatPenaltyRuleFieldLabel");
    expect(workspace).not.toContain('{missingPenaltyFields.join(", ")}');
  });

  it("routes all refactored API routes and server helpers through sanitized database error handling", () => {
    for (const file of SANITIZED_ERROR_PATHS) {
      const source = readRepoFile(file);
      const usesSanitizer =
        source.includes("apiSafeDatabaseError") ||
        source.includes("sanitizeDatabaseError");
      expect(
        usesSanitizer,
        `${file} must use sanitizeDatabaseError / apiSafeDatabaseError`
      ).toBe(true);
      expect(source, `${file} should not forward raw rpcErr.message`).not.toContain(
        "rpcErr.message"
      );
      expect(
        source,
        `${file} should not forward raw rpcErr?.message`
      ).not.toContain("rpcErr?.message");
      expect(
        source,
        `${file} should not forward raw lookupError.message`
      ).not.toContain("lookupError.message");
      expect(
        source,
        `${file} should not pass raw error.message directly to apiError`
      ).not.toMatch(/apiError\([^)]*\b(?:error|rpcErr|lookupError)\??\.message/);
    }

    const fallback = sanitizeDatabaseError(
      { message: "unexpected internal postgres detail" },
      "Unable to save changes right now."
    );
    expect(fallback.isMissingObject).toBe(false);
    expect(fallback.safeMessage).toBe("Unable to save changes right now.");
  });

  it("prevents raw RPC error leaks from worker submissions and penalty upserts", async () => {
    const workerRoute = readRepoFile("app/api/worker/submissions/route.ts");
    const penaltiesHelper = readRepoFile("lib/server/penalties.ts");

    expect(workerRoute).toContain("apiSafeDatabaseError(");
    expect(workerRoute).toContain('"SUBMISSION_SAVE_FAILED"');
    expect(workerRoute).not.toContain("rpcErr?.message");
    expect(workerRoute).not.toContain("rpcErr.message");

    expect(penaltiesHelper).toContain('"ASSESSMENT_UPSERT_FAILED"');
    expect(penaltiesHelper).not.toContain("rpcErr?.message");
    expect(penaltiesHelper).not.toContain("rpcErr.message");

    const submissionMissingRes = apiSafeDatabaseError(
      "SUBMISSION_SAVE_FAILED",
      {
        message:
          "Could not find the function public.create_submission_atomic(...) in the schema cache",
      },
      "Unable to save your submission right now. Please retry.",
      500
    );
    expect(submissionMissingRes.status).toBe(503);
    const submissionMissingBody = await submissionMissingRes.json();
    expect(submissionMissingBody.code).toBe("WORKSPACE_UNAVAILABLE");
    expect(submissionMissingBody.message).not.toContain(
      "create_submission_atomic"
    );
    expect(submissionMissingBody.message).not.toContain("schema cache");

    const submissionRlsRes = apiSafeDatabaseError(
      "SUBMISSION_SAVE_FAILED",
      {
        message: 'violates row-level security policy for relation "submissions"',
      },
      "Unable to save your submission right now. Please retry.",
      500
    );
    expect(submissionRlsRes.status).toBe(500);
    const submissionRlsBody = await submissionRlsRes.json();
    expect(submissionRlsBody.code).toBe("SUBMISSION_SAVE_FAILED");
    expect(submissionRlsBody.message).toBe(
      "Unable to save your submission right now. Please retry."
    );
    expect(submissionRlsBody.message).not.toContain("row-level security");
    expect(submissionRlsBody.message).not.toContain("submissions");

    const penaltyMissing = sanitizeDatabaseError(
      {
        message:
          "Could not find the function public.upsert_penalty_assessment_atomic(...) in the schema cache",
      },
      "Unable to save penalty assessment right now."
    );
    expect(penaltyMissing.isMissingObject).toBe(true);
    expect(penaltyMissing.safeMessage).not.toContain(
      "upsert_penalty_assessment_atomic"
    );
    expect(penaltyMissing.safeMessage).not.toContain("schema cache");

    const penaltyInternal = sanitizeDatabaseError(
      {
        message:
          'duplicate key value violates unique constraint "penalty_assessments_pkey"',
      },
      "Unable to save penalty assessment right now."
    );
    expect(penaltyInternal.isMissingObject).toBe(false);
    expect(penaltyInternal.safeMessage).toBe(
      "Unable to save penalty assessment right now."
    );
    expect(penaltyInternal.safeMessage).not.toContain("penalty_assessments_pkey");
    expect(penaltyInternal.safeMessage).not.toContain("duplicate key value");
  });

  it("prevents raw query and storage signing error leaks across server helpers", () => {
    const clientPortal = readRepoFile("lib/server/client-portal.ts");
    const reviews = readRepoFile("lib/server/reviews.ts");
    const penalties = readRepoFile("lib/server/penalties.ts");
    const notifications = readRepoFile("lib/server/notifications.ts");

    for (const [name, src] of [
      ["client-portal.ts", clientPortal],
      ["reviews.ts", reviews],
      ["penalties.ts", penalties],
      ["notifications.ts", notifications],
    ] as const) {
      expect(src, `${name} must not leak raw query error messages`).not.toMatch(
        /(?:projectsRes|sitesRes|milestonesRes|policiesRes|submissionsRes|submissionRes|milestoneRes|assessmentsRes|signErr)\.error\??\.message|\bsignErr\??\.message/
      );
    }

    expect(clientPortal).toContain("[client-portal:EVIDENCE_RPC_FAILED]");
    expect(notifications).not.toContain("return { ok: false as const, error: error.message }");

    const capture = readRepoFile("components/worker/evidence-capture-client.tsx");
    expect(capture).not.toContain("Live camera API is unavailable");
  });
});
