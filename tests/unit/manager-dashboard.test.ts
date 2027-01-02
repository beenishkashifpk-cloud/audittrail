import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  DUE_SOON_WINDOW_MS,
  classifyMilestoneDeadline,
  formatDashboardActivityMessage,
  formatDeadlineStatusLabel,
} from "@/lib/domain/manager-dashboard";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Manager Dashboard redesign invariants", () => {
  const BASE_NOW = new Date("2026-12-28T12:00:00Z").getTime();

  it("classifies milestone deadlines cleanly into Overdue, Due Soon, and Upcoming", () => {
    expect(
      classifyMilestoneDeadline(new Date(BASE_NOW - 60_000).toISOString(), BASE_NOW)
    ).toBe("overdue");
    expect(
      classifyMilestoneDeadline(
        new Date(BASE_NOW + DUE_SOON_WINDOW_MS).toISOString(),
        BASE_NOW
      )
    ).toBe("due_soon");
    expect(
      classifyMilestoneDeadline(
        new Date(BASE_NOW + DUE_SOON_WINDOW_MS + 60_000).toISOString(),
        BASE_NOW
      )
    ).toBe("upcoming");
    expect(classifyMilestoneDeadline("invalid-date", BASE_NOW)).toBeNull();

    expect(formatDeadlineStatusLabel("overdue")).toBe("Overdue");
    expect(formatDeadlineStatusLabel("due_soon")).toBe("Due Soon");
    expect(formatDeadlineStatusLabel("upcoming")).toBe("Upcoming");
  });

  it("formats recent activity into plain customer-friendly English", () => {
    expect(
      formatDashboardActivityMessage({
        actorName: "manager.demo",
        isCurrentUser: true,
        milestoneTitle: "Mounting Rail Anchoring",
        oldStatus: "submitted",
        newStatus: "approved",
      })
    ).toBe("You approved Mounting Rail Anchoring.");

    expect(
      formatDashboardActivityMessage({
        actorName: "manager.demo",
        isCurrentUser: true,
        milestoneTitle: "PV Module Array Placement",
        oldStatus: "submitted",
        newStatus: "rejected",
      })
    ).toBe("You rejected PV Module Array Placement.");

    expect(
      formatDashboardActivityMessage({
        actorName: "Demo Worker",
        isCurrentUser: false,
        milestoneTitle: "Inverter Mounting",
        oldStatus: "pending",
        newStatus: "submitted",
      })
    ).toBe("Demo Worker submitted new evidence for Inverter Mounting.");

    expect(
      formatDashboardActivityMessage({
        actorName: "",
        isCurrentUser: false,
        milestoneTitle: "Site Setup",
        oldStatus: null,
        newStatus: "pending",
      })
    ).toBe("Team member added Site Setup.");
  });

  it("uses the 5 simplified sections and removes redundant Dashboard clutter", () => {
    const dashboard = readRepoFile(
      "components/manager/manager-dashboard-client.tsx"
    );

    expect(dashboard).toContain("A quick view of your projects and tasks.");
    expect(dashboard).toContain("Needs Your Review");
    expect(dashboard).toContain("Items to Check");
    expect(dashboard).toContain("Approved Submissions");
    expect(dashboard).toContain("Active Projects");
    expect(dashboard).toContain("Project Progress");
    expect(dashboard).toContain("Milestones Needing Attention");
    expect(dashboard).toContain("Recent Activity");
    expect(dashboard).toContain("No active projects yet.");
    expect(dashboard).toContain("No milestones need attention right now.");

    // Ensure removed clutter and mixed review statuses stay out
    expect(dashboard).not.toContain("Command Overview");
    expect(dashboard).not.toContain("Similar Photos");
    expect(dashboard).not.toContain("Evidence Review Queue");
    expect(dashboard).not.toContain("Awaiting your decision");
    expect(dashboard).not.toContain("MilestoneStatusPill");
  });

  it("preserves Dashboard auth check, RLS queries, and slimmed submission/profile selects", () => {
    const page = readRepoFile("app/manager/page.tsx");
    expect(page).toContain('if (!rolesSet.has("manager") && !isAdmin)');
    expect(page).toContain('.select("location_status, duplicate_status")');
    expect(page).toContain("id !== ctx.userId");
    expect(page).toContain("deriveSystemVerificationStatus");
  });

  it("applies the 5-tier Manager card design system while preserving the Navy/Amber/Canvas theme", () => {
    const theme = readRepoFile("components/manager/manager-theme.css");
    const dashboard = readRepoFile(
      "components/manager/manager-dashboard-client.tsx"
    );
    const aiPanel = readRepoFile("components/manager/ai-evidence-panel.tsx");

    // Theme tokens locked
    expect(theme).toContain("--navy: #102a43;");
    expect(theme).toContain("--manager-amber: #f4b740;");
    expect(theme).toContain("--surface-canvas: #f5f7fa;");
    expect(theme).toContain("--brand-primary: #0f766e;");

    // All 5 card surface classes + semantic KPI accents defined without glass blur
    expect(theme).toContain(".manager-kpi-card-interactive");
    expect(theme).not.toContain("backdrop-filter:");
    expect(theme).toContain(".manager-kpi-accent-amber");
    expect(theme).toContain(".manager-kpi-accent-teal");
    expect(theme).toContain(".manager-kpi-accent-navy");
    expect(theme).toContain(".manager-section-panel");
    expect(theme).toContain(".manager-project-card");
    expect(theme).toContain(".manager-review-card");
    expect(theme).toContain(".manager-review-card-footer");
    expect(theme).toContain(".manager-ai-card");
    expect(theme).toContain(".manager-ai-header");
    expect(theme).toContain(".manager-support-card");

    // All card tiers + single clear review action + AI boundary applied on Dashboard
    expect(dashboard).toContain("manager-kpi-card-interactive");
    expect(dashboard).toContain("manager-section-panel");
    expect(dashboard).toContain("manager-project-card");
    expect(dashboard).toContain("manager-review-card");
    expect(dashboard).toContain("manager-review-card-footer");
    expect(dashboard).toContain("manager-ai-card");
    expect(dashboard).toContain("manager-ai-header");
    expect(dashboard).toContain("manager-support-card");
    expect(dashboard).toContain("Advice only");
    expect(dashboard).toContain("Automated Checks");
    expect(dashboard).not.toContain("Verified Checks");
    // No sub-12px text on the Dashboard; project/review/AI titles use semantic h3
    expect(dashboard).not.toMatch(/text-\[(?:9|10|11)px\]/);
    expect(dashboard).toContain('<h3 className="text-sm leading-snug font-bold');
    // KPI hover must not override the semantic top accent color
    expect(theme).not.toMatch(
      /\.manager-kpi-card-interactive:hover\s*\{[^}]*\bborder-color:/
    );
    expect(dashboard).toContain("Review submission");
    expect(dashboard).toContain("View submission");
    expect(aiPanel).toContain("manager-ai-card");
  });

  it("enforces WCAG 2.2 accessibility, target sizes, landmarks, and progress contrast", () => {
    const shell = readRepoFile("components/layout/manager-shell.tsx");
    const theme = readRepoFile("components/manager/manager-theme.css");
    const dashboard = readRepoFile(
      "components/manager/manager-dashboard-client.tsx"
    );
    const badge = readRepoFile("components/ui/badge.tsx");

    expect(shell).toContain('href="#manager-main-content"');
    expect(shell).toContain('id="manager-main-content"');
    expect(shell).toContain('aria-controls="manager-mobile-drawer"');
    expect(theme).toContain("border: 1px solid #7a8ea3;");
    expect(badge).toContain("sm:whitespace-nowrap");
    expect(dashboard).toContain('aria-labelledby="heading-project-progress"');
    expect(dashboard).toContain('aria-labelledby="heading-milestones-attention"');
    expect(dashboard).toContain('aria-labelledby="heading-recent-activity"');
    expect(dashboard).toContain('aria-labelledby="heading-submissions-review"');
    expect(dashboard).toContain('aria-labelledby="heading-ai-insights"');
    expect(dashboard).toContain('aria-labelledby="heading-weather-delays"');
    expect(dashboard).toContain("min-h-[32px]");
    // Plain-English customer-friendly wording instead of internal/technical jargon
    expect(dashboard).toContain("Recent Photo Submissions");
    expect(dashboard).toContain("Rain notes only");
    expect(dashboard).not.toContain("Open queue");
    expect(dashboard).not.toContain("Verified log");
    expect(dashboard).not.toContain("Workspaces currently");
    expect(dashboard).not.toContain("Informational mode");
    expect(dashboard).not.toContain("Advisory visual summary only");
  });
});
