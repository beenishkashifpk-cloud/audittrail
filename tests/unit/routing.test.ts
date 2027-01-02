import { describe, expect, it } from "vitest";
import {
  resolveWorkspaceForMemberships,
  sanitizeRedirectPath,
} from "@/lib/domain/routing";

describe("Safe redirect & role workspace routing", () => {
  it("blocks external URLs and protocol-relative open redirects", () => {
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/welcome");
    expect(sanitizeRedirectPath("//evil.example/phish")).toBe("/welcome");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/welcome");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/welcome");
    expect(sanitizeRedirectPath(null, "/worker")).toBe("/worker");
  });

  it("allows valid internal relative application paths", () => {
    expect(sanitizeRedirectPath("/manager/projects")).toBe("/manager/projects");
    expect(sanitizeRedirectPath("/worker/capture?m=123")).toBe(
      "/worker/capture?m=123"
    );
  });

  it("resolves workspace strictly from server-verified project memberships", () => {
    expect(
      resolveWorkspaceForMemberships([
        { project_id: "p1", role: "client" },
      ])
    ).toBe("/client");

    expect(
      resolveWorkspaceForMemberships([
        { project_id: "p1", role: "worker" },
      ])
    ).toBe("/worker");

    expect(
      resolveWorkspaceForMemberships([
        { project_id: "p1", role: "worker" },
        { project_id: "p2", role: "manager" },
      ])
    ).toBe("/manager");

    expect(resolveWorkspaceForMemberships([])).toBe("/welcome");
    expect(resolveWorkspaceForMemberships([], "member")).toBe("/welcome");
    expect(resolveWorkspaceForMemberships([], "admin")).toBe("/admin");
    expect(
      resolveWorkspaceForMemberships(
        [{ project_id: "p1", role: "manager" }],
        "admin"
      )
    ).toBe("/admin");
  });
});
