import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MagneticControl,
  computeMagneticOffset,
} from "@/components/marketing/landing-effects";
import { LandingPage } from "@/components/marketing/landing-page";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Landing Page Interactive Button Redesign (Scoped)", () => {
  it("computes bounded magnetic pointer offsets without moving surrounding layout or overflowing", () => {
    const rect = { left: 100, top: 200, width: 160, height: 48 };

    expect(
      computeMagneticOffset({
        clientX: 180,
        clientY: 224,
        rect,
        maxDistance: 5,
      })
    ).toEqual({ x: 0, y: 0 });

    expect(
      computeMagneticOffset({
        clientX: 500,
        clientY: 500,
        rect,
        maxDistance: 5,
      })
    ).toEqual({ x: 5, y: 5 });

    expect(
      computeMagneticOffset({
        clientX: -50,
        clientY: 0,
        rect,
        maxDistance: 3,
      })
    ).toEqual({ x: -3, y: -3 });

    expect(
      computeMagneticOffset({
        clientX: 120,
        clientY: 210,
        rect: { left: 0, top: 0, width: 0, height: 48 },
        maxDistance: 5,
      })
    ).toEqual({ x: 0, y: 0 });
  });

  it("renders scoped tactile, glass, beam, shimmer, sliding tablist, and arrow interactions on LandingPage without nested buttons/links", () => {
    const html = renderToStaticMarkup(React.createElement(LandingPage));

    expect(html).toContain("lt-magnetic");
    expect(html).toContain("lt-btn-amber");
    expect(html).toContain("lt-btn-beam");
    expect(html).toContain("lt-btn-shimmer");
    expect(html).toContain("lt-btn-outline");
    expect(html).toContain("lt-btn-glass-light");
    expect(html).toContain("lt-btn-navy-ghost");
    expect(html).toContain("lt-btn-arrow");
    expect(html).toContain("lt-tablist");

    // Preserve valid anchor/button semantics (no async fake-spinner states on Link CTAs)
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/#how-it-works"');
    expect(html).toContain("Get Started");
    expect(html).toContain("See How It Works");
    expect(html).toContain("Sign In");
    expect(html).not.toMatch(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*?<button\b/);
  });

  it("keeps button redesign strictly scoped to .landing-theme with reduced-motion and touch-device guards", () => {
    const landingCss = readRepoFile("components/marketing/landing-theme.css");
    const globalsCss = readRepoFile("app/globals.css");
    const uiButton = readRepoFile("components/ui/button.tsx");
    const landingTsx = readRepoFile("components/marketing/landing-page.tsx");

    expect(landingCss).toContain("@property --lt-beam-angle");
    expect(landingCss).toContain("@keyframes lt-beam-spin");
    expect(landingCss).toContain(".landing-theme .lt-btn-beam::before");
    expect(landingCss).toContain(".landing-theme .lt-btn-shimmer::after");
    expect(landingCss).toContain(".landing-theme .lt-tab-indicator");
    expect(landingCss).toContain("@media (hover: none), (pointer: coarse)");
    expect(landingCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(landingCss).toContain("animation: none !important");

    // Ensure shared Button component and global app styles stay isolated from Landing effects
    expect(uiButton).not.toContain("lt-btn-beam");
    expect(uiButton).not.toContain("lt-magnetic");
    expect(globalsCss).not.toContain("lt-beam-spin");
    expect(globalsCss).not.toContain("lt-btn-shimmer");

    // Ensure MagneticControl renders cleanly around interactive links
    const magHtml = renderToStaticMarkup(
      React.createElement(
        MagneticControl,
        { maxDistance: 5 },
        React.createElement("a", { href: "/signup" }, "Get Started")
      )
    );
    expect(magHtml).toContain("lt-magnetic");
    expect(magHtml).toContain('href="/signup"');

    // Sliding tab indicator supports keyboard navigation without external dependencies
    expect(landingTsx).toContain("syncTabIndicator");
    expect(landingTsx).toContain("handleTabKeyDown");
  });
});
