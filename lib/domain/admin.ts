import type { AccountRole, ProjectRole, ProjectStatus } from "./types";

export interface AdminUserMembershipSummary {
  projectId: string;
  projectName: string;
  role: ProjectRole;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  accountRole: AccountRole;
  emailConfirmed: boolean;
  isSuspended: boolean;
  bannedUntil: string | null;
  lastSignInAt: string | null;
  createdAt: string;
  memberships: AdminUserMembershipSummary[];
}

export interface AdminProjectMemberRecord {
  userId: string;
  fullName: string;
  email: string;
  accountRole: AccountRole;
  role: ProjectRole;
  createdAt: string;
}

export interface AdminProjectRecord {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: ProjectStatus;
  createdBy: string;
  createdAt: string;
  siteCount: number;
  milestoneCount: number;
  memberCount: number;
  members: AdminProjectMemberRecord[];
}

export interface AdminActivityRecord {
  id: string;
  kind: "user_registered" | "project_created" | "member_assigned";
  summary: string;
  actorLabel: string;
  timestamp: string;
}

export interface AdminOverviewMetrics {
  totalUsers: number;
  totalProjects: number;
  activeUsers: number;
  suspendedUsers: number;
  unassignedUsers: number;
  adminUsers: number;
}

export interface AdminDashboardData {
  metrics: AdminOverviewMetrics;
  users: AdminUserRecord[];
  projects: AdminProjectRecord[];
  recentActivity: AdminActivityRecord[];
  /**
   * Honest capability note: persistent immutable admin_audit_logs table is not yet provisioned
   * (requires a separately approved migration). Admin actions emit structured server logs today.
   */
  persistentAuditLogEnabled: false;
  warnings: string[];
  generatedAt: string;
}

/**
 * Pure helper to determine whether a Supabase Auth user is currently suspended (banned).
 */
export function isAuthUserSuspended(
  bannedUntil: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!bannedUntil) return false;
  const parsed = Date.parse(bannedUntil);
  if (Number.isNaN(parsed)) return false;
  return parsed > nowMs;
}
