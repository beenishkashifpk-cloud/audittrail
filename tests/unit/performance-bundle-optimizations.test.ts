import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function getStaticRuntimeImports(src: string): string[] {
  const imports: string[] = [];
  const staticImportRegex =
    /(?:^|\n)\s*import\s+(?!type\b)(?:[^;]*?\s+from\s+)?["']([^"']+)["']\s*;/g;
  for (const match of src.matchAll(staticImportRegex)) {
    imports.push(match[1]);
  }
  return imports;
}

describe("Website-wide performance and bundle optimizations (Part B)", () => {
  it("keeps lib/domain/ai-ui.ts completely free of runtime zod imports", () => {
    const aiUi = readRepoFile("lib/domain/ai-ui.ts");
    const runtimeImports = getStaticRuntimeImports(aiUi);

    expect(runtimeImports).not.toContain("zod");
    expect(runtimeImports).toContain("@/lib/domain/manager-labels");
    expect(runtimeImports).toContain("@/lib/domain/client-labels");
    expect(aiUi).not.toMatch(/from\s+["']zod["']/);
  });

  it("prevents client components from statically bundling zod schemas or Supabase SDK", () => {
    const guardedModules = new Set([
      "@/lib/domain/schemas",
      "@/lib/domain/ai-evidence",
      "@/lib/domain/ai-intelligence",
      "@/lib/domain/worker-ai",
      "@/lib/domain/client-ai",
      "@/lib/supabase/client",
    ]);

    const guardedClientFiles = [
      "components/auth/auth-portal.tsx",
      "components/admin/admin-dashboard-client.tsx",
      "components/settings/settings-client.tsx",
      "components/manager/manager-dashboard-client.tsx",
      "components/manager/ai-intelligence-center.tsx",
      "components/manager/ai-evidence-panel.tsx",
      "components/manager/evidence-inspector-client.tsx",
      "components/worker/evidence-capture-client.tsx",
      "components/worker/worker-capture-ai-panels.tsx",
      "components/worker/worker-task-assistant.tsx",
      "components/client/client-ai-hub.tsx",
    ];

    for (const relPath of guardedClientFiles) {
      const runtimeImports = getStaticRuntimeImports(readRepoFile(relPath));
      for (const spec of runtimeImports) {
        expect(
          guardedModules.has(spec),
          `${relPath} should not statically runtime-import ${spec}`
        ).toBe(false);
      }
    }
  });

  it("code-splits CreateProjectModal and streams Manager AI Intelligence behind Suspense", () => {
    const managerDash = readRepoFile("components/manager/manager-dashboard-client.tsx");
    const projectsList = readRepoFile("components/manager/projects-list-client.tsx");
    const managerPage = readRepoFile("app/manager/page.tsx");

    expect(managerDash).toContain('import dynamic from "next/dynamic";');
    expect(managerDash).toContain('import("./create-project-modal")');
    expect(projectsList).toContain('import dynamic from "next/dynamic";');
    expect(projectsList).toContain('import("./create-project-modal")');

    expect(managerPage).toContain("<Suspense fallback={<IntelligenceCenterSkeleton />}>");
    expect(managerPage).toContain("<ManagerIntelligenceSlot");
    expect(managerPage).toContain("intelligenceSlot={intelligenceSlot}");
  });

  it("parallelizes Worker data loaders, trims signed thumbnails on dashboard, and idles NotificationBell preload", () => {
    const workerPage = readRepoFile("app/worker/page.tsx");
    const workerSubmissionsPage = readRepoFile("app/worker/submissions/page.tsx");
    const workerHistory = readRepoFile("lib/server/worker-history.ts");
    const notificationBell = readRepoFile("components/layout/notification-bell.tsx");

    expect(workerPage).toContain("signedLimit: 3");
    expect(workerPage).toContain("Promise.all([");
    expect(workerSubmissionsPage).toContain("Promise.all([");
    expect(workerHistory).toContain("signedLimit?: number");
    expect(notificationBell).toContain("requestIdleCallback");
  });
});
