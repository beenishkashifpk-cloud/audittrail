import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Frontend UI error handling, accessibility, and mobile wrapping invariants", () => {
  it("guards client evidence gallery refreshes, broken images, and client-safe fields", () => {
    const source = readRepoFile(
      "components/client/client-evidence-gallery-client.tsx"
    );

    expect(source).toContain("Alert");
    expect(source).toContain("const [loadError, setLoadError]");
    expect(source).toContain("const [brokenImageIds, setBrokenImageIds]");
    expect(source).toContain("await res.json().catch(() => null)");
    expect(source).toContain("if (!res.ok || !json?.ok)");
    expect(source).toContain("setLoadError(");
    expect(source).toContain('{loadError && <Alert tone="danger">{loadError}</Alert>}');
    expect(source).toContain("!brokenImageIds[item.submissionId]");
    expect(source).toContain("onError={() =>");
    expect(source).toContain("flex flex-wrap items-center gap-2");

    // Client-safe boundary: never expose internal storage paths, worker emails, or rejection reasons
    expect(source).not.toContain("storage_path");
    expect(source).not.toContain("storagePath");
    expect(source).not.toContain("rejectionReason");
    expect(source).not.toContain("workerEmail");
  });

  it("guards client evidence detail link refresh and zoom modal broken-image fallback", () => {
    const source = readRepoFile(
      "components/client/client-evidence-detail-client.tsx"
    );

    expect(source).toContain("const [refreshError, setRefreshError]");
    expect(source).toContain("await res.json().catch(() => null)");
    expect(source).toContain("if (!res.ok || !json?.ok)");
    expect(source).toContain("setRefreshError(");
    expect(source).toContain(
      '{refreshError && <Alert tone="danger">{refreshError}</Alert>}'
    );
    expect(source).toContain("{detail.signedImageUrl && !imageBroken ? (");
    expect(source).toContain("onError={() => setImageBroken(true)}");

    expect(source).not.toContain("storage_path");
    expect(source).not.toContain("storagePath");
    expect(source).not.toContain("rejectionReason");
    expect(source).not.toContain("workerEmail");
  });

  it("handles notification fetch failures, Escape dismissal, and mark-read accessibility", () => {
    const source = readRepoFile("components/layout/notification-bell.tsx");

    expect(source).toContain("await res.json().catch(() => null)");
    expect(source).toContain("if (!res.ok || !json?.ok || !json.data)");
    expect(source).toContain('event.key === "Escape"');
    expect(source).toContain('window.addEventListener("keydown", handleKeyDown)');
    expect(source).toContain('window.removeEventListener("keydown", handleKeyDown)');
    expect(source).toContain('setError("Could not mark alert as read.")');
    expect(source).toContain('aria-label="Mark notification as read"');
    expect(source).not.toContain("Decoupled submission");
  });

  it("displays edit and archive failures inside modals and wraps project filter tabs", () => {
    const source = readRepoFile("components/manager/projects-list-client.tsx");

    expect(source).toContain("const [modalError, setModalError]");
    expect(source).toContain("flex flex-wrap items-center gap-2");

    const safeJsonMatches = source.match(/await res\.json\(\)\.catch\(\(\) => null\)/g);
    expect(safeJsonMatches?.length).toBeGreaterThanOrEqual(2);

    const modalAlertMatches = source.match(
      /\{modalError && <Alert tone="danger">\{modalError\}<\/Alert>\}/g
    );
    expect(modalAlertMatches?.length).toBe(2);

    expect(source).toContain("Network error while updating project. Please retry.");
    expect(source).toContain("Network error while archiving project. Please retry.");
  });

  it("uses safe JSON parsing across manager review queue and penalties handlers", () => {
    const reviewQueue = readRepoFile("components/manager/review-queue-client.tsx");
    const penalties = readRepoFile("components/manager/penalties-client.tsx");

    expect(reviewQueue).toContain("await res.json().catch(() => null)");
    expect(reviewQueue).not.toMatch(/await res\.json\(\);/);

    const safePenaltyJson = penalties.match(
      /await res\.json\(\)\.catch\(\(\) => null\)/g
    );
    expect(safePenaltyJson?.length).toBeGreaterThanOrEqual(4);
    expect(penalties).not.toMatch(/await res\.json\(\);/);
    expect(penalties).toContain('title: "Refresh Failed"');
    expect(penalties).toContain('title: "Network Error"');
  });

  it("prevents narrow-viewport header overflow on client and worker dashboards", () => {
    const clientDashboard = readRepoFile(
      "components/client/client-dashboard-client.tsx"
    );
    const workerDashboard = readRepoFile(
      "components/worker/worker-dashboard-client.tsx"
    );

    expect(clientDashboard).toContain(
      "flex w-full min-w-0 items-center gap-2 sm:w-auto"
    );
    expect(clientDashboard).toContain(
      "min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink focus:border-accent sm:flex-none"
    );
    expect(workerDashboard).toContain(
      "flex flex-wrap items-center justify-between gap-1.5"
    );
    expect(workerDashboard).toContain(
      "flex flex-wrap items-center justify-between gap-2"
    );
  });
});
