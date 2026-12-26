import type { ProjectRole } from "./types";

export interface RoleMembership {
  project_id: string;
  role: ProjectRole;
}

/**
 * Prevents open-redirect vulnerabilities on auth callbacks & post-login redirects.
 * Only accepts internal relative paths starting with a single '/'.
 */
export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback = "/welcome"
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (trimmed.includes("://")) return fallback;
  return trimmed;
}

export function resolveWorkspaceForMemberships(
  memberships: RoleMembership[],
  accountRole?: "member" | "admin" | null
): "/manager" | "/worker" | "/client" | "/welcome" {
  const roles = new Set(memberships.map((m) => m.role));
  if (roles.has("manager")) return "/manager";
  if (roles.has("worker")) return "/worker";
  if (roles.has("client")) return "/client";
  if (accountRole === "admin") return "/manager";
  return "/welcome";
}
