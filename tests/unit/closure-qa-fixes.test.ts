import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocalDateTime } from "@/components/ui/formatted-date";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Closure QA runtime & performance fixes", () => {
  describe("LocalDateTime deterministic SSR rendering (no React #418)", () => {
    it("renders UTC-deterministic output during SSR even across midnight UTC vs UTC+5", () => {
      // 2026-12-23T21:47:09Z is Dec 23 in UTC and Dec 24 02:47 AM in Asia/Karachi
      const iso = "2026-12-23T21:47:09Z";
      const shortHtml = renderToStaticMarkup(
        React.createElement(LocalDateTime, {
          iso,
          variant: "shortDate",
          prefix: "Next ",
        })
      );
      expect(shortHtml).toBe("<span>Next Dec 23</span>");
      expect(shortHtml).not.toContain("suppressHydrationWarning");

      const siteTzHtml = renderToStaticMarkup(
        React.createElement(LocalDateTime, {
          iso,
          variant: "shortDate",
          timeZone: "Asia/Karachi",
          prefix: "Due ",
        })
      );
      expect(siteTzHtml).toBe("<span>Due Dec 24</span>");

      const invalidHtml = renderToStaticMarkup(
        React.createElement(LocalDateTime, {
          iso: "not-a-date",
          variant: "date",
        })
      );
      expect(invalidHtml).toBe("<span>not-a-date</span>");
    });

    it("removes raw SSR toLocaleDateString/toLocaleString calls from portal views", () => {
      const files = [
        "components/manager/manager-dashboard-client.tsx",
        "components/manager/projects-list-client.tsx",
        "components/manager/project-workspace-client.tsx",
        "components/manager/review-queue-client.tsx",
        "components/manager/evidence-inspector-client.tsx",
        "components/manager/penalties-client.tsx",
        "components/layout/notification-bell.tsx",
        "components/worker/worker-dashboard-client.tsx",
        "components/worker/evidence-capture-client.tsx",
        "components/client/client-dashboard-client.tsx",
        "components/client/client-evidence-gallery-client.tsx",
        "components/client/client-evidence-detail-client.tsx",
        "app/worker/submissions/page.tsx",
      ];
      for (const relPath of files) {
        const src = readRepoFile(relPath);
        expect(src, `${relPath} still calls toLocale* directly`).not.toMatch(
          /\.toLocale(?:Date)?String\(/
        );
      }
    });
  });

  describe("Cache Components prerender guard & duplicate auth round-trip reduction", () => {
    it("defers authenticated SSR rendering via connection() before Supabase client init", () => {
      const authSrc = readRepoFile("lib/server/auth.ts");
      expect(authSrc).toContain('import { connection } from "next/server";');
      const reqFnStart = authSrc.indexOf("export async function requireAuthenticatedPage");
      const reqFnSlice = authSrc.slice(reqFnStart, reqFnStart + 420);
      expect(reqFnSlice.indexOf("await connection();")).toBeGreaterThan(-1);
      expect(reqFnSlice.indexOf("await connection();")).toBeLessThan(
        reqFnSlice.indexOf("await getAuthenticatedContext();")
      );
      expect(authSrc).toContain("export const getRequestSupabaseClient = cache(");
      expect(authSrc).toContain("getUserProjectMemberships(user.id)");
    });

    it("uses getClaims() in proxy.ts while preserving getUser() in server auth", () => {
      const proxySrc = readRepoFile("proxy.ts");
      expect(proxySrc).toContain("await supabase.auth.getClaims();");
      expect(proxySrc).not.toContain("await supabase.auth.getUser();");

      const authSrc = readRepoFile("lib/server/auth.ts");
      expect(authSrc).toContain("await supabase.auth.getUser();");
    });

    it("reuses getRequestSupabaseClient across authenticated Server Component loaders", () => {
      const pages = [
        "app/manager/page.tsx",
        "app/manager/projects/page.tsx",
        "app/manager/projects/[projectId]/page.tsx",
        "app/settings/page.tsx",
        "app/worker/page.tsx",
        "app/worker/capture/page.tsx",
        "app/worker/submissions/page.tsx",
      ];
      for (const relPath of pages) {
        const src = readRepoFile(relPath);
        expect(src, `${relPath} should reuse getRequestSupabaseClient`).toContain(
          "getRequestSupabaseClient()"
        );
        expect(src, `${relPath} still calls createServerSupabaseClient`).not.toContain(
          "createServerSupabaseClient"
        );
      }
    });

    it("parallelizes approved evidence RPC with core client portal queries", () => {
      const src = readRepoFile("lib/server/client-portal.ts");
      const promiseAllStart = src.indexOf("evidenceRpcResults,");
      const promiseAllEnd = src.indexOf("const loadError =");
      expect(promiseAllStart).toBeGreaterThan(-1);
      expect(promiseAllEnd).toBeGreaterThan(promiseAllStart);
      expect(src.slice(promiseAllStart, promiseAllEnd)).toContain(
        '"get_client_approved_evidence_records"'
      );
    });

    it("avoids createPortal actionSlot hydration mismatches in ManagerShell", () => {
      const shell = readRepoFile("components/layout/manager-shell.tsx");
      expect(shell).not.toContain("createPortal");
      expect(shell).not.toContain("actionSlotRef");
      expect(shell).toContain("setHeaderAction");
    });
  });
});
