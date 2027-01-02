import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatClientDistanceCompact,
  formatClientImageFormat,
  formatClientPlural,
  formatClientProjectStatus,
} from "@/lib/domain/client-labels";
import {
  calculateClientProjectProgress,
  toClientMilestoneStatus,
} from "@/lib/domain/client-portal";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Client Portal UI Redesign, Navigation, Privacy & Domain Invariants", () => {
  it("aligns Client /settings inside ClientShell with consistent navigation and cards", () => {
    const settingsPage = readRepoFile("app/settings/page.tsx");
    const settingsClient = readRepoFile("components/settings/settings-client.tsx");
    const clientShell = readRepoFile("components/layout/client-shell.tsx");
    const clientTheme = readRepoFile("components/client/client-theme.css");

    expect(settingsPage).toContain("ClientLayoutProvider");
    expect(settingsPage).toContain("ClientShell");
    expect(settingsPage).toContain("inClientShell={isClientOnlyShell}");

    expect(settingsClient).toContain("inClientShell?: boolean;");
    expect(settingsClient).toContain("client-context-strip");
    expect(settingsClient).toContain("client-card flex h-full flex-col border-t-[3px] border-t-[#102A43]");
    expect(settingsClient).toContain("if (inManagerShell || inWorkerShell || inClientShell)");

    expect(clientShell).toContain('label: "Overview"');
    expect(clientShell).toContain('label: "Approved Photos"');
    expect(clientShell).toContain('label: "Profile"');
    expect(clientShell).toContain("border-t-[3px] border-t-[#102A43]");
    expect(clientTheme).toContain('button[aria-label="In-app notifications"]');
  });

  it("uses one overall progress indicator, 3 genuine KPIs, multi-project isolation, and responsive timeline on Client Dashboard", () => {
    const dash = readRepoFile("components/client/client-dashboard-client.tsx");
    const skeleton = readRepoFile("components/client/client-content-skeleton.tsx");

    expect(dash).toContain('label="Completed Stages"');
    expect(dash).toContain('label="Upcoming Stages"');
    expect(dash).toContain('label="Approved Photos"');
    expect(dash).not.toContain('label="Left"');
    expect(dash).not.toContain('subtext=""');

    expect(dash).toContain("ProjectStatusIcon");
    expect(dash).toContain("window.history.replaceState");
    expect(dash).toContain("space-y-3 md:hidden");
    expect(dash).toContain("hidden overflow-x-auto");
    expect(dash).toContain("Overall Progress");
    expect(dash).toContain("Combined progress across all projects shared with your account.");

    expect(dash).not.toContain("All Projects");
    expect(dash).not.toContain("storage_path");
    expect(dash).not.toContain("rejectionReason");
    expect(dash).not.toContain("workerEmail");

    expect(skeleton).toContain("grid-cols-1 gap-4 sm:grid-cols-3");
  });

  it("groups Approved Photos cleanly by project, syncs filters, and maintains client-safe image viewing", () => {
    const gallery = readRepoFile("components/client/client-evidence-gallery-client.tsx");
    const detail = readRepoFile("components/client/client-evidence-detail-client.tsx");

    expect(gallery).toContain("groupedEvidence");
    expect(gallery).toContain("aspect-[4/3]");
    expect(gallery).toContain("window.history.replaceState");
    expect(gallery).toContain("Project overview");
    expect(gallery).toContain('href={`/client?projectId=${encodeURIComponent(group.projectId)}`}');
    expect(gallery).not.toContain("All Projects");

    expect(detail).toContain('href={`/client/evidence?projectId=${encodeURIComponent(detail.projectId)}`}');
    expect(detail).toContain("View Full Size");
    expect(detail).toContain("Reload photo");
    expect(detail).toContain("Approval Dates");
    expect(detail).toContain("Site Information");
    expect(detail).toContain("formatClientImageFormat(detail.mimeType)");
    expect(detail).toContain("formatFriendlyTimezone(detail.siteTimezone)");
    expect(detail).not.toContain("detail.imageWidth");
    expect(detail).not.toContain("storage_path");
    expect(detail).not.toContain("rejectionReason");
    expect(detail).not.toContain("workerEmail");
  });

  it("computes genuine client progress metrics and human-readable status/distance labels", () => {
    expect(
      calculateClientProjectProgress(["approved", "pending", "submitted", "rejected"])
    ).toEqual({
      totalMilestones: 4,
      completedMilestones: 1,
      pendingMilestones: 3,
      progressPercent: 25,
    });

    expect(toClientMilestoneStatus("approved")).toBe("approved");
    expect(toClientMilestoneStatus("rejected")).toBe("pending");

    expect(formatClientProjectStatus("active")).toBe("Active");
    expect(formatClientProjectStatus("completed")).toBe("Completed");
    expect(formatClientProjectStatus("archived")).toBe("Archived");
    expect(formatClientImageFormat("image/webp")).toBe("WebP");
    expect(formatClientPlural(1, "photo")).toBe("1 photo");
    expect(formatClientPlural(3, "photo")).toBe("3 photos");
    expect(formatClientDistanceCompact(85)).toBe("85m");
    expect(formatClientDistanceCompact(1500)).toBe("1.5 km");
  });
});
