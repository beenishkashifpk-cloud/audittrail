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
});
