import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Sparkles } from "lucide-react";
import {
  ManagerActionButton,
  ManagerSlidingTabs,
  computeManagerMagneticOffset,
} from "@/components/manager/manager-interactive";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Manager Portal premium button interaction system", () => {
  it("clamps magnetic offsets cleanly to <= 4px and guards zero-sized rects", () => {
    expect(
      computeManagerMagneticOffset({
        clientX: 120,
        clientY: 60,
        rect: { left: 100, top: 50, width: 0, height: 40 },
        maxDistance: 3,
      })
    ).toEqual({ x: 0, y: 0 });

    const maxPositive = computeManagerMagneticOffset({
      clientX: 999,
      clientY: 999,
      rect: { left: 100, top: 50, width: 120, height: 40 },
      maxDistance: 8,
    });
    expect(maxPositive).toEqual({ x: 4, y: 4 });

    const maxNegative = computeManagerMagneticOffset({
      clientX: -50,
      clientY: -50,
      rect: { left: 100, top: 50, width: 120, height: 40 },
      maxDistance: 3,
    });
    expect(maxNegative).toEqual({ x: -3, y: -3 });

    const center = computeManagerMagneticOffset({
      clientX: 160,
      clientY: 70,
      rect: { left: 100, top: 50, width: 120, height: 40 },
      maxDistance: 3,
    });
    expect(center).toEqual({ x: 0, y: 0 });
  });

  it("renders ManagerActionButton genuine idle -> loading -> success states without hydration drift", () => {
    const idleHtml = renderToStaticMarkup(
      React.createElement(
        ManagerActionButton,
        { tone: "amber", beam: true, shimmer: true, magnetic: true },
        "Create Project"
      )
    );
    expect(idleHtml).toContain('data-action-state="idle"');
    expect(idleHtml).toContain("manager-btn-amber");
    expect(idleHtml).toContain("manager-btn-beam");
    expect(idleHtml).toContain("manager-btn-shimmer");
    expect(idleHtml).toContain("manager-magnetic");
    expect(idleHtml).toContain("Create Project");
    expect(idleHtml).not.toContain('aria-busy="true"');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        ManagerActionButton,
        {
          tone: "teal",
          loading: true,
          loadingLabel: "Approving...",
          succeeded: false,
        },
        "Approve Photo"
      )
    );
    expect(loadingHtml).toContain('data-action-state="loading"');
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain("disabled");
    expect(loadingHtml).toContain("Approving...");

    const successHtml = renderToStaticMarkup(
      React.createElement(
        ManagerActionButton,
        {
          tone: "navy",
          loading: false,
          succeeded: true,
          successLabel: "Saved",
        },
        "Save Site"
      )
    );
    expect(successHtml).toContain('data-action-state="success"');
    expect(successHtml).toContain("Saved");
    expect(successHtml).not.toContain("manager-btn-beam");
  });

  it("renders ManagerSlidingTabs with accessible roving focus and badges", () => {
    const html = renderToStaticMarkup(
      React.createElement(ManagerSlidingTabs, {
        ariaLabel: "Project intelligence views",
        variant: "panel",
        value: "brief",
        onChange: () => {},
        options: [
          {
            value: "brief",
            label: "Progress Brief",
            icon: Sparkles,
            id: "tab-brief",
            controlsId: "panel-brief",
            count: 3,
          },
          {
            value: "notifications",
            label: "Notifications",
            id: "tab-notif",
            controlsId: "panel-notif",
            badge: 2,
          },
        ],
      })
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('data-pill-ready="false"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("Progress Brief");
    expect(html).toContain("Notifications");
    expect(html).toContain(">3<");
    expect(html).toContain(">2<");
  });

  it("scopes all custom Manager button motion and reduced-motion rules cleanly under .manager-portal", () => {
    const css = readRepoFile("components/manager/manager-theme.css");

    expect(css).toContain("@property --mgr-beam-angle");
    expect(css).toContain("@keyframes mgr-beam-spin");
    expect(css).toContain(".manager-portal .manager-btn-beam");
    expect(css).toContain(".manager-portal .manager-btn-shimmer");
    expect(css).toContain(".manager-portal .manager-btn-teal");
    expect(css).toContain(".manager-portal .manager-btn-glass");
    expect(css).toContain(".manager-portal .manager-btn-glass-dark");
    expect(css).toContain(".manager-portal .manager-btn-danger-outline");
    expect(css).toContain(".manager-portal .manager-arrow-right");
    expect(css).toContain(".manager-portal .manager-arrow-left");
    expect(css).toContain(".manager-portal .manager-tablist");
    expect(css).toContain(".manager-portal .manager-tab-pill");
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).not.toContain("backdrop-filter:");
  });

  it("upgrades all Manager Portal screens while gating Settings to Manager shell and preserving shared portals", () => {
    const dashboard = readRepoFile("components/manager/manager-dashboard-client.tsx");
    const projects = readRepoFile("components/manager/projects-list-client.tsx");
    const createModal = readRepoFile("components/manager/create-project-modal.tsx");
    const workspace = readRepoFile("components/manager/project-workspace-client.tsx");
    const queue = readRepoFile("components/manager/review-queue-client.tsx");
    const inspector = readRepoFile("components/manager/evidence-inspector-client.tsx");
    const aiPanel = readRepoFile("components/manager/ai-evidence-panel.tsx");
    const aiCenter = readRepoFile("components/manager/ai-intelligence-center.tsx");
    const penalties = readRepoFile("components/manager/penalties-client.tsx");
    const shell = readRepoFile("components/layout/manager-shell.tsx");
    const settings = readRepoFile("components/settings/settings-client.tsx");

    expect(dashboard).toContain("ManagerActionButton");
    expect(dashboard).toContain("ManagerMagnetic");
    expect(dashboard).toContain("manager-btn-glass");

    expect(projects).toContain("ManagerSlidingTabs");
    expect(projects).toContain("ManagerActionButton");
    expect(projects).toContain("manager-btn-danger-outline");

    expect(createModal).toContain("ManagerActionButton");
    expect(createModal).toContain("markCreatedSuccess()");

    expect(workspace).toContain("useTransientSuccess");
    expect(workspace).toContain("ManagerActionButton");
    expect(workspace).toContain("manager-btn-glass");

    expect(queue).toContain("ManagerSlidingTabs");
    expect(queue).toContain("useTransientSuccess");

    expect(inspector).toContain('tone="teal"');
    expect(inspector).toContain("manager-btn-glass-dark");

    expect(aiPanel).toContain("useTransientSuccess");
    expect(aiPanel).toContain("Check Complete");

    expect(aiCenter).toContain("ManagerSlidingTabs");
    expect(aiCenter).toContain("Brief Ready");
    expect(aiCenter).toContain("Report Ready");

    expect(penalties).toContain("ManagerSlidingTabs");
    expect(penalties).toContain("markSiteWeatherChecked");
    expect(penalties).toContain("Weather Checked");

    expect(shell).toContain("manager-shell-icon-btn");
    expect(shell).toContain("manager-nav-link");
    expect(shell).toContain("manager-btn-glass-dark");

    expect(settings).toContain("inManagerShell ? (");
    expect(settings).toContain("markProfileSaved()");
    expect(settings).toContain("markPasswordUpdated()");

    // Non-Manager components stay free of Manager button primitives
    const sharedButton = readRepoFile("components/ui/button.tsx");
    expect(sharedButton).not.toContain("manager-btn");
    expect(sharedButton).not.toContain("ManagerActionButton");
  });
});
