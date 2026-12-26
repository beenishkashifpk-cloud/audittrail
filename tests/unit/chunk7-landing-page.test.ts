import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const pageSource = fs.readFileSync(
  path.resolve(process.cwd(), "app/page.tsx"),
  "utf8"
);

const landingSource = fs.readFileSync(
  path.resolve(process.cwd(), "components/marketing/landing-page.tsx"),
  "utf8"
);

const publicShellSource = fs.readFileSync(
  path.resolve(process.cwd(), "components/layout/public-shell.tsx"),
  "utf8"
);

const globalsCssSource = fs.readFileSync(
  path.resolve(process.cwd(), "app/globals.css"),
  "utf8"
);

describe("Public SaaS Landing Page Redesign — Structure, Assets, Copy & Honesty Rules", () => {
  it("renders LandingPage cleanly on / with SEO metadata and Open Graph image", () => {
    expect(pageSource).toContain(
      'import { LandingPage } from "@/components/marketing/landing-page"'
    );
    expect(pageSource).toContain("return <LandingPage />;");
    expect(pageSource).not.toContain('redirect("/login")');
    expect(pageSource).toContain("/images/og-audittrail.jpg");
    expect(pageSource).toContain("openGraph:");
    expect(pageSource).toContain("twitter:");
  });

  it("uses the streamlined 5-part structure with a single H1 and required anchor targets", () => {
    expect(landingSource.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(landingSource).toContain("Proof of work you can actually audit.");
    expect(landingSource).toContain("Construction &amp; solar project teams");
    expect(landingSource).toContain(
      "Capture site photos against project milestones, review location"
    );
    expect(landingSource).toContain('id="top"');
    expect(landingSource).toContain('id="preview"');
    expect(landingSource).toContain('id="how-it-works"');
    expect(landingSource).toContain('id="features"');
    expect(landingSource).toContain('id="security"');
    expect(landingSource).not.toContain('id="problem"');
    expect(landingSource).not.toContain("Why Field Reporting Breaks Down");
    expect(landingSource).toContain("Set Up");
    expect(landingSource).toContain("Capture");
    expect(landingSource).toContain("Review");
    expect(landingSource).toContain("Share");
    expect(landingSource).toContain(
      "Evidence with context. Decisions with accountability."
    );
    expect(landingSource).toContain(
      "Bring clear accountability to every project."
    );
    expect(landingSource).toContain("<PublicHeader />");
    expect(landingSource).toContain("<PublicFooter />");
  });

  it("preserves CTA destinations, accessible role-switcher tabs, and required disclaimer", () => {
    expect(landingSource).toContain('href="/signup"');
    expect(landingSource).toContain('href="/login"');
    expect(landingSource).toContain('href="/#how-it-works"');
    expect(landingSource).toContain('role="tablist"');
    expect(landingSource).toContain('role="tabpanel"');
    expect(landingSource).toContain('aria-controls="preview-tabpanel"');
    expect(landingSource).toContain(
      "aria-labelledby={`preview-tab-${activeTab}`}"
    );
    expect(landingSource).toContain("Illustrative Preview");
    expect(landingSource).toContain("grid-cols-3");
    expect(landingSource).toContain("Manager decision log");
    expect(landingSource).toContain(
      "Automated location and photo checks support review. They do not"
    );
    expect(publicShellSource).toContain("Open-Meteo.com");
    expect(publicShellSource).toContain("CC BY 4.0");
  });

  it("stores optimized hero WebP and Open Graph image locally within performance budget", () => {
    const heroPath = path.resolve(
      process.cwd(),
      "public/images/hero-solar-site.webp"
    );
    const ogPath = path.resolve(
      process.cwd(),
      "public/images/og-audittrail.jpg"
    );
    expect(fs.existsSync(heroPath)).toBe(true);
    expect(fs.existsSync(ogPath)).toBe(true);
    expect(fs.statSync(heroPath).size).toBeLessThanOrEqual(150 * 1024);
    expect(fs.statSync(ogPath).size).toBeLessThanOrEqual(150 * 1024);
    expect(landingSource).toContain('src="/images/hero-solar-site.webp"');
    expect(landingSource).toContain("priority");
    expect(globalsCssSource).toContain("prefers-reduced-motion: reduce");
    expect(globalsCssSource).toContain(".animate-badge-reveal");

    const badgeKeyframes = globalsCssSource.match(
      /@keyframes\s+badge-reveal\s*\{[\s\S]*?\n\}/
    )?.[0];
    expect(badgeKeyframes).toBeDefined();
    expect(badgeKeyframes).not.toMatch(/opacity:\s*0\s*;/);

    const badgeRule = globalsCssSource.match(
      /\.animate-badge-reveal\s*\{[^}]*\}/
    )?.[0];
    expect(badgeRule).toBeDefined();
    expect(badgeRule).not.toContain("120ms");
  });

  it("removes academic/student branding and Pasadena coordinates with zero fake claims or secrets", () => {
    const combined = `${landingSource}\n${publicShellSource}`;
    expect(combined).not.toMatch(/University Semester Project/i);
    expect(combined).not.toMatch(/university prototype/i);
    expect(combined).not.toMatch(/AuditTrail Project Team/i);
    expect(combined).not.toMatch(/Beenish|Rida|Hamiza/i);
    expect(combined).not.toContain("Pasadena");
    expect(combined).not.toContain("34.1478");
    expect(combined).not.toMatch(/SOC\s*2/i);
    expect(combined).not.toMatch(/ISO\s*27001/i);
    expect(combined).not.toMatch(/99\.99?%/i);
    expect(combined).not.toMatch(/trusted by \d+/i);
    expect(combined).not.toContain("createAdminSupabaseClient");
    expect(combined).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(combined).not.toContain("storage_path");
    expect(combined).not.toContain("lh3.googleusercontent.com");
  });
});
