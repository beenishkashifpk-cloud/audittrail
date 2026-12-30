import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Portal overhaul P0 fixes and persistent shell invariants", () => {
  it("keeps Delays & Weather customer-friendly summary cards decoupled from email delivery", () => {
    const penalties = readRepoFile("components/manager/penalties-client.tsx");
    expect(penalties).toContain('label="Weather Checks"');
    expect(penalties).toContain('label="Weather-Related Delay Days"');
    expect(penalties).toContain('label="Awaiting Review"');
    expect(penalties).toContain('label="Late-Fee Status"');
    expect(penalties).not.toContain('subtext={pluralize(overview.counts.failedEmails, "failed email")}');
    expect(penalties).toContain("View Notifications");
    expect(penalties).toContain("effectiveProjectId");
  });

  it("aligns Evidence Review Items to Check count and URL filter params with Dashboard", () => {
    const reviewsServer = readRepoFile("lib/server/reviews.ts");
    const reviewsPage = readRepoFile("app/manager/reviews/page.tsx");
    const reviewQueue = readRepoFile("components/manager/review-queue-client.tsx");
    const dashboard = readRepoFile("components/manager/manager-dashboard-client.tsx");

    expect(reviewsServer).toContain("verificationNeedsAttention");
    expect(reviewsServer).toContain('i.systemVerificationStatus !== "passed"');
    expect(reviewsPage).toContain("initialReviewStatus");
    expect(reviewsPage).toContain("initialVerificationFilter");
    expect(reviewsPage).toContain("getManagerReviewQueue(ctx.userId, {},");
    expect(reviewsPage).toContain('key={`${initialReviewStatus ?? "auto"}:${initialVerificationFilter ?? "all"}:${initialProjectId ?? "all"}`}');

    expect(dashboard).toContain('href="/manager/reviews?status=pending_review"');
    expect(dashboard).toContain('href="/manager/reviews?checks=attention"');

    expect(reviewQueue).toContain('label="Items to Check"');
    expect(reviewQueue).toContain("queue.counts.verificationNeedsAttention");
    expect(reviewQueue).toContain("${queue.counts.verificationFailed} failed · ${queue.counts.similarityFlagged} similar");
    expect(reviewQueue).not.toContain('pluralize(queue.counts.verificationFailed, "failed")');
    expect(reviewQueue).toContain('subtext="Approved by manager"');
    expect(reviewQueue).not.toContain("rejected · ${pluralize(queue.counts.total");
    expect(reviewQueue).toContain("table-auto");
    expect(reviewQueue).not.toContain("min-w-[700px]");
  });

  it("adds safe plain-English UX guards on Project Workspace", () => {
    const workspace = readRepoFile("components/manager/project-workspace-client.tsx");
    expect(workspace).toContain("Photo Submission Distance (m)");
    expect(workspace).toContain("does not look up an address automatically");
    expect(workspace).toMatch(/does\s+not\s+send\s+email\s+invitations/);
    expect(workspace).toContain("classifyMilestoneDeadline");
    expect(workspace).toContain("SIMILARITY_PRESETS");
    expect(workspace).toContain("Turn On Late-Fee Calculations?");
    expect(workspace).toContain('aria-current={isCurrent ? "location" : undefined}');
  });

  it("guards recordedPenaltiesCount when penaltiesVisible is false", () => {
    const clientPortal = readRepoFile("lib/server/client-portal.ts");
    expect(clientPortal).toContain("const penaltiesVisible = policyByProject.get(pid) ?? false;");
    expect(clientPortal).toMatch(
      /penaltiesVisible\s*\?\s*\(penaltyCountByProject\.get\(pid\)\s*\?\?\s*0\)\s*:\s*0/
    );
  });

  it("mounts persistent Suspense-safe layouts and defers NotificationBell across Worker and Client portals", () => {
    const workerLayout = readRepoFile("app/worker/layout.tsx");
    const workerShell = readRepoFile("components/layout/worker-shell.tsx");
    const clientLayout = readRepoFile("app/client/layout.tsx");
    const clientShell = readRepoFile("components/layout/client-shell.tsx");

    expect(workerLayout).toContain("WorkerLayoutProvider");
    expect(workerShell).toContain("showNotifications={Boolean(meta.userEmail)}");
    expect(workerShell).toContain("<React.Suspense");
    expect(workerShell).toContain("worker-theme.css");

    expect(clientLayout).toContain("ClientLayoutProvider");
    expect(clientShell).toContain("showNotifications={Boolean(meta.userEmail)}");
    expect(clientShell).toContain("<React.Suspense");
    expect(clientShell).toContain("client-theme.css");
  });

  it("uses clear plain-English error messages when policy or assessment rows are missing", () => {
    const penaltiesServer = readRepoFile("lib/server/penalties.ts");
    expect(penaltiesServer).toContain("Delay and weather settings are not configured for this project yet.");
    expect(penaltiesServer).toContain("This delay record could not be found.");
  });

  it("logs lookup error metadata in getManagerSubmissionDetail without exposing secrets", () => {
    const reviewsServer = readRepoFile("lib/server/reviews.ts");
    expect(reviewsServer).toContain("[reviews:LOOKUP_FAILED]");
  });
});
