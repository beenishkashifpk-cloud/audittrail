import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Master overhaul regression guards", () => {
  it("syncs projectId to the URL and filters items locally on SSR reload in Manager Review Queue", () => {
    const src = readRepoFile("components/manager/review-queue-client.tsx");
    expect(src).toContain("syncUrlParams({ projectId: nextProjectId });");
    expect(src).toContain("if (projectId && item.projectId !== projectId) return false;");
    expect(src).toContain("if (siteId && item.siteId !== siteId) return false;");
    expect(src).toContain("if (milestoneId && item.milestoneId !== milestoneId) return false;");
    expect(src).toContain('aria-label="Refresh"');
    expect(src).toContain("sr-only sm:not-sr-only");
  });

  it("renders em-dash instead of zero counts when Worker dashboard fails to load", () => {
    const src = readRepoFile("components/worker/worker-dashboard-client.tsx");
    expect(src).toContain('{loadError ? "—" : todoMilestones.length}');
    expect(src).toContain('{loadError ? "—" : rejectedMilestones.length}');
    expect(src).toContain('{loadError ? "—" : waitingMilestones.length}');
    expect(src).toContain('{loadError ? "—" : approvedMilestones.length}');
  });

  it("adds client-side search and clear-filters support to Client Evidence Gallery", () => {
    const src = readRepoFile("components/client/client-evidence-gallery-client.tsx");
    expect(src).toContain('id="client-gallery-search"');
    expect(src).toContain('placeholder="Search milestones or sites..."');
    expect(src).toContain("visibleEvidence");
    expect(src).toContain("No matching approved photos");
    expect(src).toContain("Clear filters");
  });

  it("renders DuplicateStatusPill in Client Evidence Detail only when policy exposes it", () => {
    const src = readRepoFile("components/client/client-evidence-detail-client.tsx");
    expect(src).toContain("DuplicateStatusPill");
    expect(src).toContain("detail.duplicateStatus !== null");
    expect(src).toContain("<DuplicateStatusPill status={detail.duplicateStatus} />");
  });

  it("wires Edit Milestone, preserves projectId link, and structures 4 numbered Settings sections", () => {
    const src = readRepoFile("components/manager/project-workspace-client.tsx");
    expect(src).toContain("openEditMilestoneModal");
    expect(src).toContain("openCreateMilestoneModal");
    expect(src).toContain("handleSaveMilestone");
    expect(src).toContain("/api/projects/${project.id}/milestones/${editingMilestoneId}");
    expect(src).toContain('href={`/manager/penalties?projectId=${project.id}`}');
    expect(src).toContain("1. Project Privacy");
    expect(src).toContain("2. Evidence Checks");
    expect(src).toContain("3. Delay &amp; Weather Rules");
    expect(src).toContain("4. Late-Fee Controls");
  });

  it("renders accessible Open-Meteo rainfall chart with aligned threshold scale in Delays & Weather", () => {
    const src = readRepoFile("components/manager/penalties-client.tsx");
    expect(src).toContain("Daily Rainfall vs. Project Threshold");
    expect(src).toContain('aria-label="Daily rainfall chart"');
    expect(src).toContain("At or above threshold");
    expect(src).toContain("relative flex h-36 items-end gap-4 border-b border-[#D9E2EC]");
    expect(src).toContain("w.fetch_status === \"success\" && w.rainfall_mm !== null");
  });

  it("blocks silent fallback to another task when capture URL targets a blocked milestone", () => {
    const page = readRepoFile("app/worker/capture/page.tsx");
    const src = readRepoFile("components/worker/evidence-capture-client.tsx");
    expect(page).toContain('key={params.milestoneId ?? "auto"}');
    expect(src).toContain("const defaultId = requestedBlockedReason");
    expect(src).toContain("Task Already Approved");
    expect(src).toContain("Already Sent for Review");
    expect(src).toContain("Choose Another Task");
    expect(src).toContain('router.replace("/worker/capture", { scroll: false });');
  });

  it("clearly labels rejection reasons as Worker-visible and Client-hidden without exposing Manager history to Workers or Clients", () => {
    const inspector = readRepoFile("components/manager/evidence-inspector-client.tsx");
    const workerPage = readRepoFile("app/worker/page.tsx");
    const clientPortal = readRepoFile("lib/server/client-portal.ts");
    expect(inspector).toContain("Reason for Rejection (Visible to Worker)");
    expect(inspector).toContain("Never shown in the Client Portal.");
    expect(workerPage).not.toContain("milestone_status_history");
    expect(clientPortal).not.toContain("review_notes");
    expect(clientPortal).not.toContain("milestone_status_history");
  });
});
