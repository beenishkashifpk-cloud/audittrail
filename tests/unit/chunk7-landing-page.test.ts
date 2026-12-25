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

describe("Chunk 7 (Hamiza): Public SaaS Landing Page Structure, CTAs & Honesty Rules", () => {
  it("renders the LandingPage component cleanly on / without redirecting away", () => {
    expect(pageSource).toContain('import { LandingPage } from "@/components/marketing/landing-page"');
    expect(pageSource).toContain("return <LandingPage />;");
    expect(pageSource).not.toContain('redirect("/login")');
  });

  it("includes all 8 required sections with matching anchor navigation targets", () => {
    expect(landingSource).toContain('id="top"');
    expect(landingSource).toContain('id="preview"');
    expect(landingSource).toContain('id="problem"');
    expect(landingSource).toContain('id="solution"');
    expect(landingSource).toContain('id="how-it-works"');
    expect(landingSource).toContain('id="features"');
    expect(landingSource).toContain('id="security"');
    expect(landingSource).toContain("<PublicHeader />");
    expect(landingSource).toContain("<PublicFooter />");
    expect(publicShellSource).toContain('href="/#features"');
    expect(publicShellSource).toContain('href="/#how-it-works"');
    expect(publicShellSource).toContain("Open-Meteo.com");
  });

  it("wires authentic CTA destinations (/signup, /login, /#features) and role switcher tabs", () => {
    expect(landingSource).toContain('href="/signup"');
    expect(landingSource).toContain('href="/login"');
    expect(landingSource).toContain('href="/#features"');
    expect(landingSource).toContain('role="tablist"');
    expect(landingSource).toContain('role="tabpanel"');
    expect(landingSource).toContain('aria-controls="preview-tabpanel"');
    expect(landingSource).toContain("aria-labelledby={`preview-tab-${activeTab}`}");
    expect(landingSource).toContain("Illustrative Preview");
  });

  it("contains zero fabricated testimonials, fake metrics, non-existent certifications, or server secrets", () => {
    const combined = `${landingSource}\n${publicShellSource}`;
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
