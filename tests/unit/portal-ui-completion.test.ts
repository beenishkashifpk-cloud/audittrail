import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Phases 1–5 Portal UI Completion & Security Header Invariants", () => {
  it("sets minimal safe Content-Security-Policy in next.config.ts without breaking Next.js", () => {
    const cfg = readRepoFile("next.config.ts");
    expect(cfg).toContain("Content-Security-Policy");
    expect(cfg).toContain("frame-ancestors 'none'");
    expect(cfg).toContain("base-uri 'self'");
    expect(cfg).toContain("form-action 'self'");
    expect(cfg).toContain("object-src 'none'");
  });

  it("keeps Manager Dashboard pending CTA and 5-row activity cap, and archived empty state on Projects", () => {
    const dash = readRepoFile("components/manager/manager-dashboard-client.tsx");
    expect(dash).toContain("Review {pluralize(metrics.needsReview, \"photo\")}");
    expect(dash).toContain("recentActivity.slice(0, 5)");

    const projects = readRepoFile("components/manager/projects-list-client.tsx");
    expect(projects).toContain("No archived projects");
    expect(projects).toContain("Short code (optional)");
    expect(projects).toContain("line-clamp-1");
  });

  it("collapses AI details, hides raw Neurons, and keeps prompt-injection warning and sticky Inspector actions", () => {
    const aiPanel = readRepoFile("components/manager/ai-evidence-panel.tsx");
    expect(aiPanel).toContain("AI photo check");
    expect(aiPanel).toContain("Advice only");
    expect(aiPanel).toContain("Show details");
    expect(aiPanel).toContain("AI can see");
    expect(aiPanel).toContain("AI can&apos;t confirm");
    expect(aiPanel).not.toContain("Neurons (measured)");
    expect(aiPanel).not.toContain("Neurons (est.)");
    expect(aiPanel).toContain("You decide.");

    const inspector = readRepoFile("components/manager/evidence-inspector-client.tsx");
    expect(inspector).toContain("lg:sticky lg:top-20");
    expect(inspector).toContain("Quick retake reasons");
    expect(inspector).toContain("Ask for retake");
  });

  it("applies navy/amber identity to standalone Settings header and hides password checklist until typing", () => {
    const settings = readRepoFile("components/settings/settings-client.tsx");
    expect(settings).toContain("bg-[#102A43]");
    expect(settings).toContain('tone="dark"');
    expect(settings).toContain("newPassword.length > 0 || passwordStatus?.tone === \"danger\"");
    expect(settings).toContain("Your team sees this name.");
    expect(settings).toContain("Your projects");
  });

  it("adds Worker location privacy line, Client grouped Approved Photos, Timeline/Updates tabs, and removes seconds from LocalDateTime", () => {
    const capture = readRepoFile("components/worker/evidence-capture-client.tsx");
    expect(capture).toContain("We use location to confirm you&apos;re at the site.");

    const gallery = readRepoFile("components/client/client-evidence-gallery-client.tsx");
    expect(gallery).toContain("groupedEvidence");

    const clientDash = readRepoFile("components/client/client-dashboard-client.tsx");
    expect(clientDash).toContain('role="tablist"');
    expect(clientDash).toContain("Timeline ({overview.milestones.length})");
    expect(clientDash).toContain("Recent Updates ({overview.recentActivity.length})");

    const formattedDate = readRepoFile("components/ui/formatted-date.tsx");
    expect(formattedDate).not.toContain('second: "2-digit"');
  });
});
