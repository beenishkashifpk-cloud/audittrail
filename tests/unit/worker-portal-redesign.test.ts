import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatWorkerDistanceSummary } from "@/lib/domain/display-text";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Worker Portal Mobile-First UX, Navigation, Security & Visual System", () => {
  it("wraps Worker /settings inside WorkerShell with aligned navigation and accessible controls", () => {
    const settingsPage = readRepoFile("app/settings/page.tsx");
    const settingsClient = readRepoFile("components/settings/settings-client.tsx");
    const workerShell = readRepoFile("components/layout/worker-shell.tsx");
    const workerTheme = readRepoFile("components/worker/worker-theme.css");

    expect(settingsPage).toContain("WorkerLayoutProvider");
    expect(settingsPage).toContain("WorkerShell");
    expect(settingsPage).toContain("inWorkerShell={isWorkerOnlyShell}");
    expect(settingsClient).toContain("inWorkerShell?: boolean;");
    expect(settingsClient).toContain("h-11 w-11");
    expect(settingsClient).toContain('bg-[#1B3A57] px-3.5 text-xs font-semibold whitespace-nowrap text-white');
    expect(workerShell).toContain('pathname === "/settings"');
    expect(workerShell).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(workerTheme).toContain('button[aria-label="In-app notifications"]');
  });

  it("provides plain-language filters, retake priority, max 3 thumbnails, and accurate distance checks on My Tasks", () => {
    const workerPage = readRepoFile("app/worker/page.tsx");
    const workerDashboard = readRepoFile("components/worker/worker-dashboard-client.tsx");

    expect(workerPage).toContain("loadWorkerOwnSubmissions");
    expect(workerPage).toContain("locationStatus: s.locationStatus");
    expect(workerPage).not.toContain("milestone_status_history");

    expect(workerDashboard).toContain('"To do"');
    expect(workerDashboard).toContain('"Redo"');
    expect(workerDashboard).toContain('"Sent"');
    expect(workerDashboard).toContain('"Done"');
    expect(workerDashboard).toContain("Retake Photo");
    expect(workerDashboard).toContain("Take Photo");
    expect(workerDashboard).toContain("No tasks yet. Ask your manager.");
    expect(workerDashboard).toContain("No photos sent yet.");
    expect(workerDashboard).toContain("history.slice(0, 3)");
    expect(workerDashboard).toContain(
      "formatWorkerDistanceSummary(\n                        item.distanceMeters,\n                        item.siteRadiusMeters,\n                        item.locationStatus\n                      )"
    );
    expect(formatWorkerDistanceSummary(272_000, null, "outside")).toBe(
      "Too far from site (272 km)"
    );
  });

  it("enforces camera-only capture, explicit location consent, checkbox placement above Send photo, and Details receipt on Take Photo", () => {
    const capture = readRepoFile("components/worker/evidence-capture-client.tsx");

    expect(capture).toContain("Show this in your photo:");
    expect(capture).toContain("We use location to confirm you&apos;re at the site.");
    expect(capture).toContain("navigator.permissions.query");
    expect(capture).toContain("Share Location");
    expect(capture).toContain("Turn on location");
    expect(capture).toContain("Weak signal. Move outside and try again.");
    expect(capture).toContain("Take a new photo. Gallery photos aren&apos;t allowed.");
    expect(capture).toContain("Send anyway. My manager will check the location.");
    expect(capture).toContain("Sent! Your manager will check it.");
    expect(capture).not.toContain("Live camera API is unavailable");

    // Confirmation checkbox must sit directly before the primary Send photo action
    const checkboxIdx = capture.indexOf("Send anyway. My manager will check the location.");
    const sendBtnIdx = capture.indexOf("Send photo");
    expect(checkboxIdx).toBeGreaterThan(-1);
    expect(sendBtnIdx).toBeGreaterThan(checkboxIdx);
  });

  it("renders History with thumbnails, retake notes/CTAs, 44px Details trigger, and never exposes private storage_path to Client Components", () => {
    const historyPage = readRepoFile("app/worker/submissions/page.tsx");
    const serverHelper = readRepoFile("lib/server/worker-history.ts");

    expect(historyPage).toContain("loadWorkerOwnSubmissions");
    expect(historyPage).toContain("formatWorkerHistoryCheckLine");
    expect(historyPage).toContain("Retake Photo");
    expect(historyPage).toContain("min-h-[44px]");
    expect(historyPage).toContain("<details");
    expect(historyPage).toContain("Location accuracy:");

    expect(serverHelper).toContain('import "server-only";');
    expect(serverHelper).toContain('.eq("worker_id", userId)');
    expect(serverHelper).toContain("createSignedUrl");
    expect(serverHelper).toContain("sanitizeWorkerRetakeNote");
  });
});
