import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Manager portal screens 1-5 UX and visual consistency regressions", () => {
  it("prevents mobile header truncation and keeps accessible controls in ManagerShell", () => {
    const shell = readRepoFile("components/layout/manager-shell.tsx");
    expect(shell).toContain("min-[390px]:text-[15px]");
    expect(shell).toContain('aria-label="Open navigation menu"');
    expect(shell).toContain('aria-label="Account menu"');
    expect(shell).toContain("hidden h-3.5 w-3.5 text-[#486581] sm:block");
  });

  it("keeps Manager Dashboard section header links single-line on mobile", () => {
    const dashboard = readRepoFile("components/manager/manager-dashboard-client.tsx");
    expect(dashboard).toContain("shrink-0 whitespace-nowrap");
    expect(dashboard).toContain("View all milestones");
    expect(dashboard).toContain("Open all");
  });

  it("uses unified toolbar, balanced grids, and 36px+ action controls on Projects & Sites", () => {
    const projects = readRepoFile("components/manager/projects-list-client.tsx");
    expect(projects).toContain("manager-section-panel");
    expect(projects).toContain("manager-project-card");
    expect(projects).toContain("visible.length === 2 || visible.length === 4");
    expect(projects).toContain("Reset filters");
    expect(projects).toContain("min-h-[36px]");
    expect(projects).toContain("All milestones approved");
    expect(projects).toContain("No upcoming due date");
  });

  it("unifies KPI accent cards, filter heights, and clear actions on Evidence Review", () => {
    const queue = readRepoFile("components/manager/review-queue-client.tsx");
    expect(queue).toContain("manager-kpi-card-interactive manager-kpi-accent-amber");
    expect(queue).toContain("manager-kpi-card-interactive manager-kpi-accent-danger");
    expect(queue).toContain("manager-kpi-card-interactive manager-kpi-accent-teal");
    expect(queue).toContain("Clear filters");
    expect(queue).not.toContain('placeholder="Search submissions..."\n                  className="h-9');
    expect(queue).not.toContain("You decide.");
  });

  it("removes raw location tokens, duplicate badges, and sub-12px labels on Delays & Weather", () => {
    const penalties = readRepoFile("components/manager/penalties-client.tsx");
    expect(penalties).toContain("manager-context-strip");
    expect(penalties).toContain("manager-section-panel");
    expect(penalties).toContain("manager-project-card");
    expect(penalties).toContain("formatWorkerLocationLabel(");
    expect(penalties).not.toContain('locationStatus.replaceAll("_", " ")');
    expect(penalties).not.toContain("text-[11px]");
    expect(penalties).toContain("min-h-[36px]");
  });

  it("masks password placeholders, aligns card buttons, and keeps standalone roles intact on Profile & Account", () => {
    const settings = readRepoFile("components/settings/settings-client.tsx");
    expect(settings).not.toContain("PASSWORD_EXAMPLE_PLACEHOLDER");
    expect(settings).toContain('placeholder="Enter a new password"');
    expect(settings).toContain("items-stretch gap-6 xl:grid-cols-2");
    expect(settings).toContain("Back to Workspace");
    expect(settings).toContain("Your projects");
  });
});
