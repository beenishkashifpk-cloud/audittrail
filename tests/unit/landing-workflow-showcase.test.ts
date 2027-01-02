import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "@/components/marketing/landing-page";

const WORKFLOW_PHOTOS = [
  "public/images/workflow-set-up.webp",
  "public/images/workflow-capture.webp",
  "public/images/workflow-review.webp",
  "public/images/workflow-share.webp",
] as const;

const LEGACY_WORKFLOW_SVGS = [
  "public/images/workflow-set-up.svg",
  "public/images/workflow-capture.svg",
  "public/images/workflow-review.svg",
  "public/images/workflow-share.svg",
] as const;

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Landing Page Natural Photography Workflow Showcase", () => {
  it("stores optimized local WebP photographs for all four workflow stages within strict size budgets", () => {
    for (const relPath of WORKFLOW_PHOTOS) {
      const fullPath = path.resolve(process.cwd(), relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size).toBeGreaterThan(5 * 1024);
      expect(stat.size).toBeLessThanOrEqual(75 * 1024);

      const header = fs.readFileSync(fullPath).subarray(0, 12).toString("ascii");
      expect(header.startsWith("RIFF")).toBe(true);
      expect(header.endsWith("WEBP")).toBe(true);
    }

    for (const legacyPath of LEGACY_WORKFLOW_SVGS) {
      expect(fs.existsSync(path.resolve(process.cwd(), legacyPath))).toBe(false);
    }
  });

  it("renders lazy-loaded 720x504 photography across #how-it-works while preserving Hero CTAs and 244dba2 interactions", () => {
    const html = renderToStaticMarkup(React.createElement(LandingPage));

    expect(html).toContain('id="how-it-works"');
    expect(html).toContain("From Site Setup to Project Visibility");
    expect(html).toContain("One connected workflow for organizing projects");

    for (const src of [
      "workflow-set-up.webp",
      "workflow-capture.webp",
      "workflow-review.webp",
      "workflow-share.webp",
    ]) {
      expect(html).toContain(src);
    }

    expect(html).toContain("Set Up");
    expect(html).toContain("Capture");
    expect(html).toContain("Review");
    expect(html).toContain("Share");
    expect(html).not.toContain("workflow-set-up.svg");
    expect(html).not.toMatch(/alt="[^"]*screenshot/i);
    expect(html).not.toMatch(/alt="[^"]*illustration/i);

    // Preserve Landing button redesign (244dba2) and hero navigation
    expect(html).toContain("lt-magnetic");
    expect(html).toContain("lt-btn-beam");
    expect(html).toContain("lt-btn-shimmer");
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/#how-it-works"');
  });

  it("enables AVIF + WebP optimization in next.config.ts and scopes calm workflow transitions under .landing-theme", () => {
    const nextConfig = readRepoFile("next.config.ts");
    const landingCss = readRepoFile("components/marketing/landing-theme.css");
    const globalsCss = readRepoFile("app/globals.css");
    const uiButton = readRepoFile("components/ui/button.tsx");

    expect(nextConfig).toContain("image/avif");
    expect(nextConfig).toContain("image/webp");

    expect(landingCss).toContain(".landing-theme .lt-workflow-card");
    expect(landingCss).toContain(".landing-theme .lt-workflow-img");
    expect(landingCss).toContain(".landing-theme .lt-workflow-connector");
    expect(landingCss).toContain("@media (hover: none), (pointer: coarse)");
    expect(landingCss).toContain("@media (prefers-reduced-motion: reduce)");

    expect(globalsCss).not.toContain("lt-workflow-card");
    expect(uiButton).not.toContain("lt-workflow-card");
  });
});
