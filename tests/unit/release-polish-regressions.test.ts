import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Badge } from "@/components/ui/badge";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Release polish regressions", () => {
  describe("Badge display utility overrides & Client mobile header", () => {
    it("emits inline-flex by default on Badge", () => {
      const html = renderToStaticMarkup(
        React.createElement(Badge, { tone: "verified" }, "Approved")
      );
      expect(html).toContain("inline-flex");
    });

    it("omits unconditional inline-flex when caller passes a display override like hidden sm:inline-flex", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Badge,
          { tone: "verified", className: "hidden sm:inline-flex" },
          "Read-Only Client Portal"
        )
      );
      const classMatch = html.match(/class="([^"]+)"/);
      expect(classMatch).not.toBeNull();
      const tokens = (classMatch?.[1] ?? "").split(/\s+/);
      expect(tokens).toContain("hidden");
      expect(tokens).toContain("sm:inline-flex");
      expect(tokens).not.toContain("inline-flex");
    });

    it("keeps ClientShell Read-Only badge hidden on mobile screens below sm", () => {
      const clientShell = readRepoFile("components/layout/client-shell.tsx");
      expect(clientShell).toContain(
        '<Badge tone="verified" className="hidden sm:inline-flex">'
      );
      expect(clientShell).toContain("gap-2 px-4 sm:gap-4");
    });
  });

  describe("Worker live camera stream reinitialization", () => {
    it("attaches the live MediaStream deterministically via callback ref + effect and gates capture on cameraReady", () => {
      const source = readRepoFile(
        "components/worker/evidence-capture-client.tsx"
      );
      expect(source).not.toContain("requestAnimationFrame(");
      expect(source).toContain("ref={attachVideoElement}");
      expect(source).toContain("onLoadedMetadata={() => setCameraReady(true)}");
      expect(source).toContain("onPlaying={() => setCameraReady(true)}");
      expect(source).toContain("disabled={!cameraReady}");
      expect(source).toContain('cameraReady ? "Capture" : "Starting Camera..."');
      expect(source).toContain("videoRef.current.pause();");
      expect(source).toContain("revokeCurrentPreview();");
      expect(source).toContain("Capture Next Milestone");
      expect(source).toContain("submittedMilestoneIds");
    });
  });

  describe("Hydration warning guards on SSR-rendered client date formatting", () => {
    const clientDateFiles = [
      "components/worker/worker-dashboard-client.tsx",
      "components/worker/evidence-capture-client.tsx",
      "components/manager/manager-dashboard-client.tsx",
      "components/manager/project-workspace-client.tsx",
      "components/manager/review-queue-client.tsx",
      "components/manager/evidence-inspector-client.tsx",
      "components/manager/penalties-client.tsx",
      "components/client/client-dashboard-client.tsx",
      "components/client/client-evidence-gallery-client.tsx",
      "components/client/client-evidence-detail-client.tsx",
    ];

    it.each(clientDateFiles)(
      "guards every toLocaleDateString/toLocaleString call with suppressHydrationWarning in %s",
      (relPath) => {
        const source = readRepoFile(relPath);
        const lines = source.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (/toLocale(?:Date)?String\(/.test(lines[i])) {
            const contextWindow = lines
              .slice(Math.max(0, i - 6), i + 1)
              .join("\n");
            expect(
              contextWindow,
              `Missing suppressHydrationWarning near ${relPath}:${i + 1}`
            ).toContain("suppressHydrationWarning");
          }
        }
      }
    );
  });
});
