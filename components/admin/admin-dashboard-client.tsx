"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Ban,
  CheckCircle2,
  FolderKanban,
  Mail,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { PasswordPolicyChecklist } from "@/components/auth/password-policy-checklist";
import { AdminShell, type AdminSectionTab } from "@/components/layout/admin-shell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  LocalDateTime,
  MetricCard,
  Modal,
} from "@/components/ui";
import type {
  AdminActivityRecord,
  AdminDashboardData,
  AdminProjectMemberRecord,
  AdminProjectRecord,
  AdminUserRecord,
} from "@/lib/domain/admin";
import { PASSWORD_EXAMPLE_PLACEHOLDER } from "@/lib/domain/password-policy";
import type { ProjectRole, ProjectStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";

export interface AdminDashboardClientProps {
  currentAdminId: string;
  userName: string;
  userEmail: string;
  initialData: AdminDashboardData;
}

type UserFilter = "all" | "active" | "suspended" | "unassigned" | "admin";

const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  manager: "Manager",
  worker: "Worker",
  client: "Client",
};

const PROJECT_STATUS_TONES: Record<ProjectStatus, "verified" | "neutral" | "warning"> = {
  active: "verified",
  completed: "neutral",
  archived: "warning",
};

function roleBadgeTone(role: ProjectRole): "info" | "warning" | "verified" {
  if (role === "manager") return "info";
  if (role === "worker") return "warning";
  return "verified";
}

function ActivityIcon({ kind }: { kind: AdminActivityRecord["kind"] }) {
  if (kind === "user_registered") {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F2] text-[#0F766E]">
        <UserPlus className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  if (kind === "project_created") {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EDF2F7] text-[#102A43]">
        <FolderKanban className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FEF7E0] text-[#78350F]">
      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

export function AdminDashboardClient({
  currentAdminId,
  userName,
  userEmail,
  initialData,
}: AdminDashboardClientProps) {
  const [data, setData] = React.useState<AdminDashboardData>(initialData);
  const [activeTab, setActiveTab] = React.useState<AdminSectionTab>("overview");
  const [refreshing, setRefreshing] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger" | "warning" | "info";
    title?: string;
    message: string;
  } | null>(null);

  // User filters
  const [userSearch, setUserSearch] = React.useState("");
  const [userFilter, setUserFilter] = React.useState<UserFilter>("all");

  // Project filter
  const [projectSearch, setProjectSearch] = React.useState("");

  // Create / Invite user modal state
  const [createUserOpen, setCreateUserOpen] = React.useState(false);
  const [createMode, setCreateMode] = React.useState<"create" | "invite">("create");
  const [newFullName, setNewFullName] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [newConfirmPassword, setNewConfirmPassword] = React.useState("");
  const [newEmailConfirmed, setNewEmailConfirmed] = React.useState(true);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [creatingUser, setCreatingUser] = React.useState(false);

  // Suspend / Activate modal state
  const [statusTarget, setStatusTarget] = React.useState<{
    user: AdminUserRecord;
    action: "suspend" | "activate";
  } | null>(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [statusError, setStatusError] = React.useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  // Assign / Change Project Role modal state
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [assignProjectId, setAssignProjectId] = React.useState(
    initialData.projects[0]?.id ?? ""
  );
  const [assignUserId, setAssignUserId] = React.useState("");
  const [assignRole, setAssignRole] = React.useState<ProjectRole>("worker");
  const [assignError, setAssignError] = React.useState<string | null>(null);
  const [assigning, setAssigning] = React.useState(false);

  // Remove Membership confirmation modal state
  const [removeTarget, setRemoveTarget] = React.useState<{
    project: AdminProjectRecord;
    member: AdminProjectMemberRecord;
  } | null>(null);
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);

  const refreshData = React.useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          title: "Refresh Failed",
          message:
            typeof json?.message === "string"
              ? json.message
              : "Could not refresh administrator data right now.",
        });
        return;
      }
      setData(json.data as AdminDashboardData);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Issue",
        message: "Could not reach the server to refresh administrator data.",
      });
    } finally {
      setRefreshing(false);
    }
  }, []);

  const filteredUsers = React.useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userFilter === "active" && u.isSuspended) return false;
      if (userFilter === "suspended" && !u.isSuspended) return false;
      if (
        userFilter === "unassigned" &&
        (u.memberships.length > 0 || u.accountRole === "admin")
      ) {
        return false;
      }
      if (userFilter === "admin" && u.accountRole !== "admin") return false;
      if (q) {
        const hay = `${u.fullName} ${u.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.users, userFilter, userSearch]);

  const filteredProjects = React.useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return data.projects;
    return data.projects.filter((p) => {
      const hay = `${p.name} ${p.code ?? ""} ${p.description ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data.projects, projectSearch]);

  const unassignedUsersList = React.useMemo(
    () =>
      data.users.filter(
        (u) => u.memberships.length === 0 && u.accountRole !== "admin"
      ),
    [data.users]
  );

  function openCreateUserModal(mode: "create" | "invite" = "create") {
    setCreateMode(mode);
    setNewFullName("");
    setNewEmail("");
    setNewPassword("");
    setNewConfirmPassword("");
    setNewEmailConfirmed(true);
    setCreateError(null);
    setCreateUserOpen(true);
  }

  function openAssignModal(defaults?: {
    projectId?: string;
    userId?: string;
    role?: ProjectRole;
  }) {
    setAssignProjectId(defaults?.projectId ?? data.projects[0]?.id ?? "");
    setAssignUserId(defaults?.userId ?? data.users[0]?.id ?? "");
    setAssignRole(defaults?.role ?? "worker");
    setAssignError(null);
    setAssignOpen(true);
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    const payload = {
      mode: createMode,
      fullName: newFullName,
      email: newEmail,
      password: createMode === "create" ? newPassword : "",
      confirmPassword: createMode === "create" ? newConfirmPassword : "",
      emailConfirmed: newEmailConfirmed,
    };

    const { adminCreateUserSchema } = await import("@/lib/domain/schemas");
    const parsed = adminCreateUserSchema.safeParse(payload);
    if (!parsed.success) {
      setCreateError(
        parsed.error.issues[0]?.message ?? "Check all required user fields."
      );
      return;
    }

    setCreatingUser(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setCreateError(
          typeof json?.message === "string"
            ? json.message
            : "Unable to create or invite this user."
        );
        return;
      }

      setCreateUserOpen(false);
      setFeedback({
        tone: "success",
        title: createMode === "create" ? "Account Created" : "Invitation Sent",
        message:
          createMode === "create"
            ? `Created ${parsed.data.email} with global Member access. Assign a project role when ready.`
            : `Invitation submitted for ${parsed.data.email} with global Member access.`,
      });
      await refreshData();
    } catch {
      setCreateError("Network error while creating user account.");
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleStatusConfirm() {
    if (!statusTarget) return;
    setStatusError(null);
    setUpdatingStatus(true);
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(statusTarget.user.id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: statusTarget.action,
            reason: statusReason.trim(),
          }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setStatusError(
          typeof json?.message === "string"
            ? json.message
            : "Unable to update account status right now."
        );
        return;
      }

      const label =
        statusTarget.action === "suspend" ? "suspended" : "reactivated";
      const targetEmail = statusTarget.user.email;
      setStatusTarget(null);
      setStatusReason("");
      setFeedback({
        tone: "success",
        title:
          statusTarget.action === "suspend"
            ? "Account Suspended"
            : "Account Reactivated",
        message: `${targetEmail} has been ${label}.`,
      });
      await refreshData();
    } catch {
      setStatusError("Network error while updating account status.");
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleAssignSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAssignError(null);
    if (!assignProjectId || !assignUserId) {
      setAssignError("Select both a project and a registered user.");
      return;
    }

    setAssigning(true);
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: assignProjectId,
          userId: assignUserId,
          role: assignRole,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setAssignError(
          typeof json?.message === "string"
            ? json.message
            : "Unable to assign project role right now."
        );
        return;
      }

      const projName =
        data.projects.find((p) => p.id === assignProjectId)?.name ?? "project";
      const targetEmail =
        data.users.find((u) => u.id === assignUserId)?.email ?? "user";
      setAssignOpen(false);
      setFeedback({
        tone: "success",
        title: "Project Role Saved",
        message: `${targetEmail} is now assigned as ${PROJECT_ROLE_LABELS[assignRole]} on "${projName}".`,
      });
      await refreshData();
    } catch {
      setAssignError("Network error while saving project role.");
    } finally {
      setAssigning(false);
    }
  }

  async function handleRemoveConfirm() {
    if (!removeTarget) return;
    setRemoveError(null);
    setRemoving(true);
    try {
      const qs = new URLSearchParams({
        projectId: removeTarget.project.id,
        userId: removeTarget.member.userId,
      });
      const res = await fetch(`/api/admin/memberships?${qs.toString()}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRemoveError(
          typeof json?.message === "string"
            ? json.message
            : "Unable to remove project membership right now."
        );
        return;
      }

      const removedLabel = removeTarget.member.fullName;
      const projLabel = removeTarget.project.name;
      setRemoveTarget(null);
      setFeedback({
        tone: "success",
        title: "Member Removed",
        message: `${removedLabel} was removed from "${projLabel}".`,
      });
      await refreshData();
    } catch {
      setRemoveError("Network error while removing project membership.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <AdminShell
      activeTab={activeTab}
      onTabChange={(tab) => {
        setActiveTab(tab);
        setFeedback(null);
      }}
      userName={userName}
      userEmail={userEmail}
      unassignedCount={data.metrics.unassignedUsers}
      refreshing={refreshing}
      onRefresh={() => void refreshData()}
    >
      <div className="space-y-6">
        {data.warnings.map((warning, idx) => (
          <Alert key={idx} tone="warning" title="Partial Data Notice">
            {warning}
          </Alert>
        ))}

        {feedback && (
          <Alert tone={feedback.tone} title={feedback.title}>
            <div className="flex items-start justify-between gap-3">
              <span>{feedback.message}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss notice"
                className="shrink-0 cursor-pointer rounded p-0.5 hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </Alert>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-[#334E68]">
                  Manage registered accounts, project access roles, and platform oversight without altering existing project records.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openCreateUserModal("create")}
                  className="manager-btn-amber inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Add User
                </button>
                <button
                  type="button"
                  onClick={() => openAssignModal()}
                  disabled={data.projects.length === 0 || data.users.length === 0}
                  className="manager-btn-navy inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Assign Role
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Total Registered Users"
                value={data.metrics.totalUsers}
                subtext={`${data.metrics.adminUsers} global admin${data.metrics.adminUsers === 1 ? "" : "s"}`}
                icon={<Users className="h-4 w-4" />}
              />
              <MetricCard
                label="Total Projects"
                value={data.metrics.totalProjects}
                subtext="Across all teams and statuses"
                icon={<FolderKanban className="h-4 w-4" />}
              />
              <MetricCard
                label="Active Accounts"
                value={data.metrics.activeUsers}
                subtext={
                  data.metrics.suspendedUsers > 0
                    ? `${data.metrics.suspendedUsers} suspended`
                    : "All accounts enabled"
                }
                tone="verified"
                icon={<UserCheck className="h-4 w-4" />}
              />
              <MetricCard
                label="Unassigned Users"
                value={data.metrics.unassignedUsers}
                subtext="Awaiting project membership"
                tone={data.metrics.unassignedUsers > 0 ? "warning" : "default"}
                icon={<UserMinus className="h-4 w-4" />}
              />
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              {/* Unassigned Users Summary */}
              <section className="manager-card p-5">
                <div className="flex items-center justify-between gap-2 border-b border-[#D9E2EC] pb-3">
                  <div>
                    <h2 className="font-headline text-base font-semibold text-[#102A43]">
                      Accounts Needing Project Assignment
                    </h2>
                    <p className="text-xs text-[#52677D]">
                      New signups stay private on Pending Access until assigned to a project.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserFilter("unassigned");
                      setActiveTab("users");
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    View all
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {unassignedUsersList.length === 0 ? (
                  <EmptyState
                    title="Every member has a project"
                    description="There are currently no unassigned non-Admin accounts waiting for access."
                    className="border-none bg-transparent py-8 shadow-none"
                  />
                ) : (
                  <ul className="divide-y divide-[#EDF2F7]">
                    {unassignedUsersList.slice(0, 6).map((u) => (
                      <li
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#102A43]">
                            {u.fullName}
                          </p>
                          <p className="truncate text-xs text-[#52677D]">
                            {u.email}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={data.projects.length === 0}
                          onClick={() => openAssignModal({ userId: u.id })}
                        >
                          Assign Project Role
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Recent Platform Activity Summary */}
              <section className="manager-card p-5">
                <div className="flex items-center justify-between gap-2 border-b border-[#D9E2EC] pb-3">
                  <div>
                    <h2 className="font-headline text-base font-semibold text-[#102A43]">
                      Recent Activity
                    </h2>
                    <p className="text-xs text-[#52677D]">
                      From existing registration, project, and membership records.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("activity")}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    Full log
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {data.recentActivity.length === 0 ? (
                  <EmptyState
                    title="No recent activity yet"
                    description="Registrations, project creations, and role assignments will appear here."
                    className="border-none bg-transparent py-8 shadow-none"
                  />
                ) : (
                  <ul className="divide-y divide-[#EDF2F7]">
                    {data.recentActivity.slice(0, 6).map((item) => (
                      <li key={item.id} className="flex items-start gap-3 py-3">
                        <ActivityIcon kind={item.kind} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-[#102A43]">
                            {item.summary}
                          </p>
                          <p className="mt-0.5 text-xs text-[#52677D]">
                            {item.actorLabel} ·{" "}
                            <LocalDateTime iso={item.timestamp} variant="dateTime" />
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="manager-card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <h2 className="font-headline text-base font-semibold text-[#102A43]">
                  Need to review milestones, sites, or evidence?
                </h2>
                <p className="text-xs text-[#52677D]">
                  Your Admin account can also open the Manager workspace without losing global Admin access.
                </p>
              </div>
              <Link
                href="/manager"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-4 text-sm font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
              >
                Open Manager Workspace
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {/* TAB 2: USERS */}
        {activeTab === "users" && (
          <div className="space-y-4">
            <div className="manager-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52677D]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search by name or email..."
                    aria-label="Search users"
                    className="min-h-[40px] w-full rounded-lg border border-[#BCCCDC] bg-white py-2 pr-3 pl-9 text-sm text-[#102A43] placeholder:text-[#52677D]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter users">
                  {(
                    [
                      ["all", "All"],
                      ["active", "Active"],
                      ["suspended", "Suspended"],
                      ["unassigned", "Unassigned"],
                      ["admin", "Admins"],
                    ] as Array<[UserFilter, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUserFilter(val)}
                      className={cn(
                        "min-h-[36px] cursor-pointer rounded-lg border px-3 text-xs font-semibold transition-colors",
                        userFilter === val
                          ? "border-[#102A43] bg-[#102A43] text-white"
                          : "border-[#D9E2EC] bg-white text-[#334E68] hover:bg-[#EDF2F7]"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openCreateUserModal("invite")}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-3.5 text-sm font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Invite
                </button>
                <button
                  type="button"
                  onClick={() => openCreateUserModal("create")}
                  className="manager-btn-amber inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-4 text-sm"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Create User
                </button>
              </div>
            </div>

            <div className="manager-card overflow-hidden">
              {filteredUsers.length === 0 ? (
                <EmptyState
                  title="No matching users"
                  description="Try clearing your search or selecting a different account filter."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setUserSearch("");
                        setUserFilter("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                  className="border-none py-10 shadow-none"
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#D9E2EC] bg-[#F5F7FA] text-xs font-semibold tracking-wide text-[#52677D] uppercase">
                        <tr>
                          <th className="px-4 py-3">User</th>
                          <th className="px-4 py-3">Global Role</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Project Roles</th>
                          <th className="px-4 py-3">Joined</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2F7]">
                        {filteredUsers.map((u) => {
                          const isProtectedAdmin =
                            u.id === currentAdminId || u.accountRole === "admin";
                          return (
                            <tr key={u.id} className="hover:bg-[#F5F7FA]/60">
                              <td className="px-4 py-3.5">
                                <p className="font-semibold text-[#102A43]">
                                  {u.fullName}
                                  {u.id === currentAdminId && (
                                    <span className="ml-1.5 text-xs font-normal text-[#52677D]">
                                      (You)
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs text-[#52677D]">{u.email}</p>
                              </td>
                              <td className="px-4 py-3.5">
                                {u.accountRole === "admin" ? (
                                  <Badge tone="info">
                                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                    Global Admin
                                  </Badge>
                                ) : (
                                  <Badge tone="neutral">Member</Badge>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="flex flex-col items-start gap-1">
                                  {u.isSuspended ? (
                                    <Badge tone="danger">Suspended</Badge>
                                  ) : (
                                    <Badge tone="verified">Active</Badge>
                                  )}
                                  <span className="text-xs text-[#52677D]">
                                    {u.emailConfirmed ? "Email verified" : "Unverified"}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3.5">
                                {u.memberships.length === 0 ? (
                                  <Badge tone={u.accountRole === "admin" ? "neutral" : "warning"}>
                                    {u.accountRole === "admin"
                                      ? "Global access"
                                      : "Unassigned"}
                                  </Badge>
                                ) : (
                                  <div className="flex flex-wrap gap-1.5">
                                    {u.memberships.map((m) => (
                                      <Badge
                                        key={`${u.id}:${m.projectId}`}
                                        tone={roleBadgeTone(m.role)}
                                      >
                                        {m.projectName}: {PROJECT_ROLE_LABELS[m.role]}
                                      </Badge>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-xs text-[#52677D] whitespace-nowrap">
                                <LocalDateTime iso={u.createdAt} variant="date" />
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="flex items-center justify-end gap-2">
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={data.projects.length === 0}
                                    onClick={() => openAssignModal({ userId: u.id })}
                                  >
                                    Assign Role
                                  </Button>
                                  {isProtectedAdmin ? (
                                    <span className="px-2 text-xs font-medium text-[#52677D]">
                                      Protected
                                    </span>
                                  ) : u.isSuspended ? (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setStatusError(null);
                                        setStatusReason("");
                                        setStatusTarget({ user: u, action: "activate" });
                                      }}
                                    >
                                      Activate
                                    </Button>
                                  ) : (
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      onClick={() => {
                                        setStatusError(null);
                                        setStatusReason("");
                                        setStatusTarget({ user: u, action: "suspend" });
                                      }}
                                    >
                                      Suspend
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <ul className="divide-y divide-[#EDF2F7] md:hidden">
                    {filteredUsers.map((u) => {
                      const isProtectedAdmin =
                        u.id === currentAdminId || u.accountRole === "admin";
                      return (
                        <li key={u.id} className="space-y-3 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#102A43]">
                                {u.fullName}
                                {u.id === currentAdminId ? " (You)" : ""}
                              </p>
                              <p className="truncate text-xs text-[#52677D]">{u.email}</p>
                            </div>
                            {u.isSuspended ? (
                              <Badge tone="danger">Suspended</Badge>
                            ) : (
                              <Badge tone="verified">Active</Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <Badge tone={u.accountRole === "admin" ? "info" : "neutral"}>
                              {u.accountRole === "admin" ? "Global Admin" : "Member"}
                            </Badge>
                            {u.memberships.length === 0 ? (
                              <Badge tone={u.accountRole === "admin" ? "neutral" : "warning"}>
                                {u.accountRole === "admin" ? "Global access" : "Unassigned"}
                              </Badge>
                            ) : (
                              u.memberships.map((m) => (
                                <Badge
                                  key={`${u.id}:${m.projectId}`}
                                  tone={roleBadgeTone(m.role)}
                                >
                                  {m.projectName}: {PROJECT_ROLE_LABELS[m.role]}
                                </Badge>
                              ))
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={data.projects.length === 0}
                              onClick={() => openAssignModal({ userId: u.id })}
                            >
                              Assign Role
                            </Button>
                            {isProtectedAdmin ? (
                              <span className="inline-flex items-center px-2 text-xs text-[#52677D]">
                                Protected Admin
                              </span>
                            ) : u.isSuspended ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setStatusError(null);
                                  setStatusReason("");
                                  setStatusTarget({ user: u, action: "activate" });
                                }}
                              >
                                Activate
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => {
                                  setStatusError(null);
                                  setStatusReason("");
                                  setStatusTarget({ user: u, action: "suspend" });
                                }}
                              >
                                Suspend
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: PROJECTS & ROLES */}
        {activeTab === "projects" && (
          <div className="space-y-4">
            <div className="manager-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52677D]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search projects by name or code..."
                  aria-label="Search projects"
                  className="min-h-[40px] w-full rounded-lg border border-[#BCCCDC] bg-white py-2 pr-3 pl-9 text-sm text-[#102A43] placeholder:text-[#52677D]"
                />
              </div>
              <button
                type="button"
                disabled={data.projects.length === 0 || data.users.length === 0}
                onClick={() => openAssignModal()}
                className="manager-btn-navy inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Assign User to Project
              </button>
            </div>

            {filteredProjects.length === 0 ? (
              <div className="manager-card">
                <EmptyState
                  title="No projects found"
                  description={
                    data.projects.length === 0
                      ? "No projects exist in this environment yet."
                      : "Try clearing your project search filter."
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {filteredProjects.map((project) => {
                  const isCurrentAdminMember = project.members.some(
                    (m) => m.userId === currentAdminId && m.role === "manager"
                  );
                  return (
                    <section key={project.id} className="manager-card p-5 space-y-4">
                      <div className="flex flex-col gap-3 border-b border-[#EDF2F7] pb-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-headline text-lg font-semibold text-[#102A43]">
                              {project.name}
                            </h2>
                            {project.code && (
                              <span className="rounded bg-[#EDF2F7] px-2 py-0.5 text-xs font-semibold text-[#334E68]">
                                {project.code}
                              </span>
                            )}
                            <Badge tone={PROJECT_STATUS_TONES[project.status]}>
                              {project.status[0].toUpperCase() + project.status.slice(1)}
                            </Badge>
                          </div>
                          {project.description && (
                            <p className="text-sm text-[#334E68]">
                              {project.description}
                            </p>
                          )}
                          <p className="text-xs text-[#52677D]">
                            {project.memberCount} member{project.memberCount === 1 ? "" : "s"} ·{" "}
                            {project.siteCount} site{project.siteCount === 1 ? "" : "s"} ·{" "}
                            {project.milestoneCount} milestone{project.milestoneCount === 1 ? "" : "s"} · Created{" "}
                            <LocalDateTime iso={project.createdAt} variant="date" />
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openAssignModal({ projectId: project.id })}
                          >
                            Add / Update Member
                          </Button>
                          {isCurrentAdminMember && (
                            <Link
                              href={`/manager/projects/${project.id}`}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-[#D9E2EC] bg-white px-3 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#E6F4F2]"
                            >
                              Open in Manager
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </div>

                      {project.members.length === 0 ? (
                        <p className="text-xs text-[#52677D]">
                          No members are assigned to this project yet.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                          {project.members.map((member) => (
                            <div
                              key={`${project.id}:${member.userId}`}
                              className="flex items-center justify-between gap-3 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA]/70 px-3 py-2.5"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[#102A43]">
                                  {member.fullName}
                                  {member.userId === currentAdminId ? " (You)" : ""}
                                </p>
                                <p className="truncate text-xs text-[#52677D]">
                                  {member.email}
                                </p>
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  <Badge tone={roleBadgeTone(member.role)}>
                                    {PROJECT_ROLE_LABELS[member.role]}
                                  </Badge>
                                  {member.accountRole === "admin" && (
                                    <Badge tone="neutral">Global Admin</Badge>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAssignModal({
                                      projectId: project.id,
                                      userId: member.userId,
                                      role: member.role,
                                    })
                                  }
                                  aria-label={`Change role for ${member.fullName}`}
                                  className="cursor-pointer rounded-md border border-[#D9E2EC] bg-white px-2 py-1 text-xs font-semibold text-[#102A43] hover:bg-[#EDF2F7]"
                                >
                                  Role
                                </button>
                                {member.userId !== currentAdminId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRemoveError(null);
                                      setRemoveTarget({ project, member });
                                    }}
                                    aria-label={`Remove ${member.fullName} from ${project.name}`}
                                    className="cursor-pointer rounded-md p-1.5 text-[#B42318] hover:bg-[#FEECEB]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: AUDIT ACTIVITY */}
        {activeTab === "activity" && (
          <div className="space-y-4">
            <Alert tone="info" title="Audit Logging Status">
              Admin actions (user creation, suspension, reactivation, and project-role changes) currently emit sanitized structured server logs (no passwords, tokens, or secrets). The timeline below shows real existing timestamps from user profiles, projects, and project memberships. Persistent immutable Admin audit history in the database requires a separately approved migration.
            </Alert>

            <section className="manager-card overflow-hidden">
              <div className="border-b border-[#D9E2EC] px-5 py-4">
                <h2 className="flex items-center gap-2 font-headline text-base font-semibold text-[#102A43]">
                  <Activity className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                  Existing Platform Records Timeline
                </h2>
              </div>

              {data.recentActivity.length === 0 ? (
                <EmptyState
                  title="No records yet"
                  description="Platform account, project, and membership activity will appear here."
                  className="border-none py-10 shadow-none"
                />
              ) : (
                <ul className="divide-y divide-[#EDF2F7]">
                  {data.recentActivity.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5"
                    >
                      <div className="flex items-start gap-3">
                        <ActivityIcon kind={item.kind} />
                        <div>
                          <p className="text-sm font-medium text-[#102A43]">
                            {item.summary}
                          </p>
                          <p className="mt-0.5 text-xs text-[#52677D]">
                            {item.actorLabel}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-[#52677D] whitespace-nowrap">
                        <LocalDateTime iso={item.timestamp} variant="dateTime" />
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      {/* MODAL: Create / Invite User */}
      <Modal
        open={createUserOpen}
        onClose={() => !creatingUser && setCreateUserOpen(false)}
        title={createMode === "create" ? "Create New User Account" : "Invite User by Email"}
        description="Provision a global Member account. Project roles are assigned separately."
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#EDF2F7] p-1">
            <button
              type="button"
              onClick={() => {
                setCreateMode("create");
                setCreateError(null);
              }}
              className={cn(
                "min-h-[36px] cursor-pointer rounded-md text-xs font-semibold transition-colors",
                createMode === "create"
                  ? "bg-white text-[#102A43] shadow-xs"
                  : "text-[#52677D] hover:text-[#102A43]"
              )}
            >
              Create with Password
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateMode("invite");
                setCreateError(null);
              }}
              className={cn(
                "min-h-[36px] cursor-pointer rounded-md text-xs font-semibold transition-colors",
                createMode === "invite"
                  ? "bg-white text-[#102A43] shadow-xs"
                  : "text-[#52677D] hover:text-[#102A43]"
              )}
            >
              Send Email Invite
            </button>
          </div>

          {createError && <Alert tone="danger">{createError}</Alert>}

          <Input
            label="Full Name"
            required
            value={newFullName}
            onChange={(e) => setNewFullName(e.target.value)}
            placeholder="e.g. Ayesha Khan"
          />

          <Input
            label="Email Address"
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="name@company.com"
          />

          {createMode === "create" ? (
            <>
              <div className="space-y-1.5">
                <Input
                  label="Initial Password"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={PASSWORD_EXAMPLE_PLACEHOLDER}
                />
                <PasswordPolicyChecklist
                  id="admin-create-password-policy"
                  password={newPassword}
                  showErrors={Boolean(createError)}
                />
              </div>

              <Input
                label="Confirm Password"
                type="password"
                required
                value={newConfirmPassword}
                onChange={(e) => setNewConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
              />

              <label className="flex items-start gap-2.5 text-xs text-[#334E68]">
                <input
                  type="checkbox"
                  checked={newEmailConfirmed}
                  onChange={(e) => setNewEmailConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#BCCCDC]"
                />
                <span>
                  Mark email as already confirmed so the user can sign in immediately.
                </span>
              </label>
            </>
          ) : (
            <Alert tone="info">
              Invitation emails require Custom SMTP to be enabled in Supabase Auth and a real reachable inbox (addresses ending in .example cannot receive emails).
            </Alert>
          )}

          <div className="rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3 text-xs text-[#334E68]">
            Security guard: new accounts are always created with global{" "}
            <strong className="text-[#102A43]">Member</strong> role and zero project access. Admin roles cannot be granted from this form.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              disabled={creatingUser}
              onClick={() => setCreateUserOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="accent" loading={creatingUser}>
              {createMode === "create" ? "Create Member Account" : "Send Invite"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Suspend / Activate User */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => !updatingStatus && setStatusTarget(null)}
        title={
          statusTarget?.action === "suspend"
            ? "Suspend User Account"
            : "Reactivate User Account"
        }
        description={
          statusTarget
            ? `${statusTarget.user.fullName} (${statusTarget.user.email})`
            : undefined
        }
      >
        {statusTarget && (
          <div className="space-y-4">
            {statusError && <Alert tone="danger">{statusError}</Alert>}

            <div className="flex items-start gap-3 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3 text-sm text-[#334E68]">
              {statusTarget.action === "suspend" ? (
                <Ban className="mt-0.5 h-5 w-5 shrink-0 text-[#B42318]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0F766E]" aria-hidden="true" />
              )}
              <p>
                {statusTarget.action === "suspend"
                  ? "Suspending this account immediately blocks sign-in through Supabase Auth while preserving all existing projects, submissions, and history."
                  : "Reactivating this account restores sign-in access with the user's existing project memberships unchanged."}
              </p>
            </div>

            <Input
              label="Reason (optional)"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Brief note for server audit log"
              maxLength={500}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={updatingStatus}
                onClick={() => setStatusTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant={statusTarget.action === "suspend" ? "danger" : "primary"}
                loading={updatingStatus}
                onClick={() => void handleStatusConfirm()}
              >
                {statusTarget.action === "suspend"
                  ? "Confirm Suspend"
                  : "Confirm Reactivate"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Assign / Change Project Role */}
      <Modal
        open={assignOpen}
        onClose={() => !assigning && setAssignOpen(false)}
        title="Assign or Change Project Role"
        description="Updates project membership only; global Admin access is never modified."
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          {assignError && <Alert tone="danger">{assignError}</Alert>}

          <div className="space-y-1.5">
            <label
              htmlFor="admin-assign-project"
              className="block text-sm font-medium text-[#102A43]"
            >
              Project
            </label>
            <select
              id="admin-assign-project"
              value={assignProjectId}
              onChange={(e) => setAssignProjectId(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#BCCCDC] bg-white px-3 text-sm text-[#102A43]"
              required
            >
              <option value="">Select a project...</option>
              {data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.code ? ` (${p.code})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-assign-user"
              className="block text-sm font-medium text-[#102A43]"
            >
              Registered User
            </label>
            <select
              id="admin-assign-user"
              value={assignUserId}
              onChange={(e) => setAssignUserId(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#BCCCDC] bg-white px-3 text-sm text-[#102A43]"
              required
            >
              <option value="">Select a user...</option>
              {data.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} — {u.email}
                  {u.isSuspended ? " [Suspended]" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-assign-role"
              className="block text-sm font-medium text-[#102A43]"
            >
              Project Role
            </label>
            <select
              id="admin-assign-role"
              value={assignRole}
              onChange={(e) => setAssignRole(e.target.value as ProjectRole)}
              className="min-h-[44px] w-full rounded-lg border border-[#BCCCDC] bg-white px-3 text-sm text-[#102A43]"
              required
            >
              <option value="manager">Manager — Manages sites, milestones, team &amp; reviews</option>
              <option value="worker">Worker — Captures &amp; submits site photo evidence</option>
              <option value="client">Client — Views approved progress &amp; evidence only</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              disabled={assigning}
              onClick={() => setAssignOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="accent" loading={assigning}>
              Save Project Role
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Remove Membership Confirmation */}
      <Modal
        open={Boolean(removeTarget)}
        onClose={() => !removing && setRemoveTarget(null)}
        title="Remove Project Member"
        description={
          removeTarget ? `Project: ${removeTarget.project.name}` : undefined
        }
      >
        {removeTarget && (
          <div className="space-y-4">
            {removeError && <Alert tone="danger">{removeError}</Alert>}
            <p className="text-sm text-[#334E68]">
              Remove{" "}
              <strong className="text-[#102A43]">
                {removeTarget.member.fullName}
              </strong>{" "}
              ({removeTarget.member.email}) from{" "}
              <strong className="text-[#102A43]">
                {removeTarget.project.name}
              </strong>
              ? Their current role is{" "}
              <strong>{PROJECT_ROLE_LABELS[removeTarget.member.role]}</strong>.
              Their AuditTrail account and historical submissions will be preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={removing}
                onClick={() => setRemoveTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={removing}
                onClick={() => void handleRemoveConfirm()}
              >
                Confirm Remove
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </AdminShell>
  );
}
