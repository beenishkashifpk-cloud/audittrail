import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "@/components/marketing/landing-page";

const WORKFLOW_ASSETS = [
  "public/images/workflow-set-up.svg",
  "public/images/workflow-capture.svg",
  "public/images/workflow-review.svg",
  "public/images/workflow-share.svg",
] as const;

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Landing Page Visual Workflow Showcase", () => {
  it("stores lightweight, consistent 400x280 product SVG artwork locally without fake claims", () => {
    for (const relPath of WORKFLOW_ASSETS) {
      const fullPath = path.resolve(process.cwd(), relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size).toBeGreaterThan(500);
      expect(stat.size).toBeLessThanOrEqual(20 * 1024);

      const svg = fs.readFileSync(fullPath, "utf8");
      expect(svg).toContain('viewBox="0 0 400 280"');
      expect(svg).toContain('width="400"');
      expect(svg).toContain('height="280"');
      expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', "")).not.toMatch(
        /https?:\/\//i
      );
      expect(svg).not.toMatch(/data:image\//i);
      expect(svg).not.toMatch(/\bAI\b|confidence|score|SOC\s*2|99\./i);
    }
  });

  it("renders all four illustration-led stages in #how-it-works and preserves hero CTAs and role preview", () => {
    const html = renderToStaticMarkup(React.createElement(LandingPage));

    expect(html).toContain('id="how-it-works"');
    expect(html).toContain("From Site Setup to Project Visibility");
    expect(html).toContain("One connected workflow for organizing projects");

    for (const src of [
      "/images/workflow-set-up.svg",
      "/images/workflow-capture.svg",
      "/images/workflow-review.svg",
      "/images/workflow-share.svg",
    ]) {
      expect(html).toContain(src);
    }

    expect(html).toContain("Set Up");
    expect(html).toContain("Capture");
    expect(html).toContain("Review");
    expect(html).toContain("Share");

    // Ensure illustrations are described honestly without claiming to be live app screenshots
    expect(html).not.toMatch(/alt="[^"]*screenshot/i);

    // Preserve Landing button redesign (244dba2) and hero navigation
    expect(html).toContain("lt-magnetic");
    expect(html).toContain("lt-btn-beam");
    expect(html).toContain("lt-btn-shimmer");
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/#how-it-works"');
  });

  it("keeps workflow transitions, touch guards, and reduced-motion rules strictly scoped to .landing-theme", () => {
    const landingCss = readRepoFile("components/marketing/landing-theme.css");
    const globalsCss = readRepoFile("app/globals.css");
    const uiButton = readRepoFile("components/ui/button.tsx");

    expect(landingCss).toContain(".landing-theme .lt-workflow-card");
    expect(landingCss).toContain(".landing-theme .lt-workflow-img");
    expect(landingCss).toContain(".landing-theme .lt-workflow-connector");
    expect(landingCss).toContain("@media (hover: none), (pointer: coarse)");
    expect(landingCss).toContain("@media (prefers-reduced-motion: reduce)");

    expect(globalsCss).not.toContain("lt-workflow-card");
    expect(uiButton).not.toContain("lt-workflow-card");
  });
});
