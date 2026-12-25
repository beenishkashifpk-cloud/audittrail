import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const notFoundSource = fs.readFileSync(
  path.resolve(process.cwd(), "app/not-found.tsx"),
  "utf8"
);

describe("Custom branded 404 page (app/not-found.tsx)", () => {
  it("uses the AuditTrail public shell and Stitch v2 card components", () => {
    expect(notFoundSource).toContain('from "@/components/layout/public-shell"');
    expect(notFoundSource).toContain("<PublicHeader />");
    expect(notFoundSource).toContain("<PublicFooter />");
    expect(notFoundSource).toContain('from "@/components/ui"');
    expect(notFoundSource).toContain("<Card");
    expect(notFoundSource).toContain("<CardContent");
    expect(notFoundSource).toContain('bg-canvas text-ink');
  });

  it("renders accessible semantic markup with the required heading and friendly explanation", () => {
    expect(notFoundSource).toContain('aria-labelledby="not-found-heading"');
    expect(notFoundSource).toContain('<main');
    expect(notFoundSource).toContain('id="not-found-heading"');
    expect(notFoundSource).toContain("Page not found");
    expect(notFoundSource).toContain("Error 404");
    expect(notFoundSource).toContain("could not find that page");
    expect(notFoundSource).toContain('aria-hidden="true"');
    expect(notFoundSource).not.toContain("<button");
    expect(notFoundSource).toContain('title: "Page Not Found"');
  });

  it("provides working Back to Home (/) and Sign In (/login) links with responsive stacking", () => {
    expect(notFoundSource).toContain('href="/"');
    expect(notFoundSource).toContain("Back to Home");
    expect(notFoundSource).toContain('href="/login"');
    expect(notFoundSource).toContain("Sign In");
    expect(notFoundSource).toContain("flex flex-col gap-3 sm:flex-row");
    expect(notFoundSource).toContain("w-full");
    expect(notFoundSource).toContain("sm:w-auto");
  });

  it("never references server-only clients, secrets, or internal error details", () => {
    expect(notFoundSource).not.toContain("createAdminSupabaseClient");
    expect(notFoundSource).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(notFoundSource).not.toContain("storage_path");
    expect(notFoundSource).not.toContain("dangerouslySetInnerHTML");
  });
});
