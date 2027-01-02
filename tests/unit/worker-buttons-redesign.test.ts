import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mockUsePathname = vi.fn(() => "/worker");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => mockUsePathname(),
  useSearchParams: () => new URLSearchParams(),
}));

import {
  WorkerActionButton,
  WorkerSlidingTabs,
  computeWorkerMagneticOffset,
} from "@/components/worker/worker-interactive";
import {
  WorkerDashboardClient,
  type WorkerAssignedMilestone,
} from "@/components/worker/worker-dashboard-client";
import { EvidenceCaptureClient } from "@/components/worker/evidence-capture-client";
import { WorkerPreSubmitPhotoCheckPanel } from "@/components/worker/worker-capture-ai-panels";
import { SettingsClient } from "@/components/settings/settings-client";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

const SAMPLE_MILESTONES: WorkerAssignedMilestone[] = [
  {
    milestone_id: "m-todo-1",
    project_id: "p-1",
    project_name: "Roof Solar Array",
    site_id: "s-1",
    site_name: "Sector A",
    site_latitude: 33.6844,
    site_longitude: 73.0479,
    site_radius_meters: 150,
    site_timezone: "Asia/Karachi",
    title: "Inverter Mounting",
    description: "Mount solar inverter clearly.",
    due_at: "2027-02-01T12:00:00Z",
    status: "pending",
    submission_count: 0,
    review_notes: null,
    max_acceptable_gps_accuracy_meters: 80,
    gps_borderline_band_meters: 25,
    max_resubmissions: 3,
  },
  {
    milestone_id: "m-redo-1",
    project_id: "p-1",
    project_name: "Roof Solar Array",
    site_id: "s-1",
    site_name: "Sector A",
    site_latitude: 33.6844,
    site_longitude: 73.0479,
    site_radius_meters: 150,
    site_timezone: "Asia/Karachi",
    title: "DC Combiner Box",
    description: "Show closed weatherproof cover.",
    due_at: "2027-02-02T12:00:00Z",
    status: "rejected",
    submission_count: 1,
    review_notes: "Please photograph closer to label.",
    max_acceptable_gps_accuracy_meters: 80,
    gps_borderline_band_meters: 25,
    max_resubmissions: 3,
  },
];

describe("Worker Portal Complete Button Redesign & Safety Invariants", () => {
  it("clamps desktop magnetic pointer offsets strictly <= 4px and handles degenerate rects", () => {
    expect(
      computeWorkerMagneticOffset({
        clientX: 100,
        clientY: 100,
        rect: { left: 50, top: 50, width: 0, height: 44 },
        maxDistance: 3,
      })
    ).toEqual({ x: 0, y: 0 });

    expect(
      computeWorkerMagneticOffset({
        clientX: 999,
        clientY: 999,
        rect: { left: 100, top: 50, width: 140, height: 44 },
        maxDistance: 10,
      })
    ).toEqual({ x: 4, y: 4 });

    expect(
      computeWorkerMagneticOffset({
        clientX: -100,
        clientY: -100,
        rect: { left: 100, top: 50, width: 140, height: 44 },
        maxDistance: 3,
      })
    ).toEqual({ x: -3, y: -3 });

    expect(
      computeWorkerMagneticOffset({
        clientX: 170,
        clientY: 72,
        rect: { left: 100, top: 50, width: 140, height: 44 },
        maxDistance: 3,
      })
    ).toEqual({ x: 0, y: 0 });
  });

  it("enforces genuine idle -> loading -> success states and blocks duplicate clicks while loading", () => {
    const idleHtml = renderToStaticMarkup(
      React.createElement(
        WorkerActionButton,
        { tone: "amber", size: "field", beam: true, shimmer: true },
        "Send photo"
      )
    );
    expect(idleHtml).toContain('data-action-state="idle"');
    expect(idleHtml).toContain("worker-btn-amber");
    expect(idleHtml).toContain("worker-btn-beam");
    expect(idleHtml).toContain("worker-btn-shimmer");
    expect(idleHtml).toContain("min-h-[48px]");
    expect(idleHtml).not.toContain('aria-busy="true"');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        WorkerActionButton,
        {
          tone: "amber",
          size: "field",
          loading: true,
          loadingLabel: "Sending photo...",
          succeeded: false,
        },
        "Send photo"
      )
    );
    expect(loadingHtml).toContain('data-action-state="loading"');
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain("disabled");
    expect(loadingHtml).toContain("Sending photo...");
    expect(loadingHtml).not.toContain("worker-btn-beam");

    // Failed request restores idle/retry state and never displays success checkmark
    const retryHtml = renderToStaticMarkup(
      React.createElement(
        WorkerActionButton,
        {
          tone: "amber",
          size: "field",
          loading: false,
          succeeded: false,
        },
        "Try Sending Again"
      )
    );
    expect(retryHtml).toContain('data-action-state="idle"');
    expect(retryHtml).toContain("Try Sending Again");

    const successHtml = renderToStaticMarkup(
      React.createElement(
        WorkerActionButton,
        {
          tone: "navy",
          loading: false,
          succeeded: true,
          successLabel: "Changes Saved",
        },
        "Save Changes"
      )
    );
    expect(successHtml).toContain('data-action-state="success"');
    expect(successHtml).toContain("Changes Saved");
    expect(successHtml).not.toContain("worker-btn-beam");
  });

  it("renders WorkerSlidingTabs with roving tabindex, aria-selected, and 44px touch targets", () => {
    const tabsHtml = renderToStaticMarkup(
      React.createElement(WorkerSlidingTabs, {
        ariaLabel: "Filter tasks by status",
        value: "rejected",
        onChange: () => {},
        options: [
          { value: "all", label: "All", countNode: "2" },
          {
            value: "rejected",
            label: "Redo",
            countNode: "1",
            badgeTone: "danger",
            positiveCount: true,
          },
        ],
      })
    );

    expect(tabsHtml).toContain('role="tablist"');
    expect(tabsHtml).toContain('data-pill-ready="false"');
    expect(tabsHtml).toContain('role="tab"');
    expect(tabsHtml).toContain('aria-selected="false"');
    expect(tabsHtml).toContain('tabindex="-1"');
    expect(tabsHtml).toContain('aria-selected="true"');
    expect(tabsHtml).toContain('tabindex="0"');
    expect(tabsHtml).toContain("min-h-[44px]");
  });

  it("keeps CSS strictly scoped under .worker-portal with touch and reduced-motion safeguards and untouched shared/other portals", () => {
    const workerCss = readRepoFile("components/worker/worker-theme.css");
    const globalsCss = readRepoFile("app/globals.css");
    const sharedButton = readRepoFile("components/ui/button.tsx");
    const notificationBell = readRepoFile("components/layout/notification-bell.tsx");
    const managerDash = readRepoFile("components/manager/manager-dashboard-client.tsx");
    const clientDash = readRepoFile("components/client/client-dashboard-client.tsx");
    const landingPage = readRepoFile("components/marketing/landing-page.tsx");
    const authPortal = readRepoFile("components/auth/auth-portal.tsx");

    expect(workerCss).toContain("@property --wrk-beam-angle");
    expect(workerCss).toContain("@keyframes wrk-beam-spin");
    expect(workerCss).toContain(".worker-portal .worker-btn-amber");
    expect(workerCss).toContain(".worker-portal .worker-btn-navy");
    expect(workerCss).toContain(".worker-portal .worker-btn-glass");
    expect(workerCss).toContain(".worker-portal .worker-btn-glass-dark");
    expect(workerCss).toContain(".worker-portal .worker-btn-beam");
    expect(workerCss).toContain(".worker-portal .worker-btn-shimmer");
    expect(workerCss).toContain(".worker-portal .worker-tablist");
    expect(workerCss).toContain(".worker-portal .worker-tab-pill");
    expect(workerCss).toContain("@media (hover: none), (pointer: coarse)");
    expect(workerCss).toContain("@media (prefers-reduced-motion: reduce)");

    expect(globalsCss).not.toContain("wrk-beam-spin");
    expect(globalsCss).not.toContain("worker-btn-");
    expect(sharedButton).not.toContain("worker-btn-");
    expect(sharedButton).not.toContain("WorkerActionButton");
    expect(notificationBell).not.toContain("worker-btn-");
    expect(managerDash).not.toContain("WorkerActionButton");
    expect(clientDash).not.toContain("WorkerActionButton");
    expect(landingPage).not.toContain("worker-btn-");
    expect(authPortal).not.toContain("worker-btn-");
  });

  it("renders upgraded Worker Dashboard, Evidence Capture, Photo Check, and Worker Settings without nested interactive controls or magnetic camera buttons", () => {
    mockUsePathname.mockReturnValue("/worker");
    const dashHtml = renderToStaticMarkup(
      React.createElement(WorkerDashboardClient, {
        userName: "Demo Worker",
        userEmail: "worker.demo@audittrail.example",
        authorizedRoles: ["Worker"],
        milestones: SAMPLE_MILESTONES,
        history: [],
        aiEnabled: true,
      })
    );
    expect(dashHtml).toContain("worker-tablist");
    expect(dashHtml).toContain("worker-btn-beam");
    expect(dashHtml).toContain("worker-btn-shimmer");
    expect(dashHtml).toContain("Retake Photo");
    expect(dashHtml).toContain("Take Photo");
    expect(dashHtml).toContain("Work Assistant");
    expect(dashHtml).not.toMatch(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*?<button\b/);
    expect(dashHtml).not.toMatch(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?<a\b/);

    mockUsePathname.mockReturnValue("/worker/capture");
    const captureHtml = renderToStaticMarkup(
      React.createElement(EvidenceCaptureClient, {
        userName: "Demo Worker",
        userEmail: "worker.demo@audittrail.example",
        authorizedRoles: ["Worker"],
        milestones: SAMPLE_MILESTONES,
        initialMilestoneId: "m-todo-1",
        aiEnabled: true,
      })
    );
    expect(captureHtml).toContain("Open Camera");
    expect(captureHtml).toContain("Send photo");
    expect(captureHtml).toContain("Share Location");
    expect(captureHtml).not.toMatch(/worker-magnetic[^"]*">\s*<button[^>]*Open Camera/);

    const captureSrc = readRepoFile("components/worker/evidence-capture-client.tsx");
    expect(captureSrc).not.toContain("WorkerMagnetic");

    const photoPanelHtml = renderToStaticMarkup(
      React.createElement(WorkerPreSubmitPhotoCheckPanel, {
        checking: false,
        checkSucceeded: true,
        result: null,
        errorMessage: null,
        onRunCheck: () => {},
        onRetake: () => {},
      })
    );
    expect(photoPanelHtml).toContain('data-action-state="success"');
    expect(photoPanelHtml).toContain("Photo Checked");

    const workerSettingsHtml = renderToStaticMarkup(
      React.createElement(SettingsClient, {
        initialFullName: "Demo Worker",
        email: "worker.demo@audittrail.example",
        memberships: [{ projectId: "p-1", projectName: "Roof Solar Array", role: "worker" }],
        defaultWorkspace: "/worker",
        inWorkerShell: true,
      })
    );
    expect(workerSettingsHtml).toContain("worker-magnetic");
    expect(workerSettingsHtml).toContain("worker-btn-navy");
    expect(workerSettingsHtml).toContain("worker-btn-amber");
    expect(workerSettingsHtml).not.toContain("manager-btn-");

    // Manager and Worker SSR auth boundaries stay untouched
    expect(readRepoFile("app/worker/page.tsx")).toContain('if (!rolesSet.has("worker"))');
    expect(readRepoFile("app/worker/capture/page.tsx")).toContain('if (!rolesSet.has("worker"))');
    expect(readRepoFile("app/worker/submissions/page.tsx")).toContain('if (!rolesSet.has("worker"))');
  });
});
