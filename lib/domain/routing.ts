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
  fallback = "/manager"
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (trimmed.includes("://")) return fallback;
  return trimmed;
}

export function resolveWorkspaceForMemberships(
  memberships: RoleMembership[]
): "/manager" | "/worker" | "/client" {
  const roles = new Set(memberships.map((m) => m.role));
  if (roles.has("manager")) return "/manager";
  if (roles.has("worker")) return "/worker";
  if (roles.has("client")) return "/client";
  return "/manager";
}
