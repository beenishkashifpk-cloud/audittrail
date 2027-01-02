"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarClock,
  FolderKanban,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  EmptyState,
  Input,
  LocalDateTime,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import {
  ManagerActionButton,
  ManagerSlidingTabs,
} from "@/components/manager/manager-interactive";
import {
  formatProjectStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";

const CreateProjectModal = dynamic(
  () => import("./create-project-modal").then((m) => m.CreateProjectModal),
  { ssr: false }
);

export interface ManagedProjectSummary {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: "active" | "completed" | "archived";
  siteCount: number;
  milestoneCount: number;
  approvedCount: number;
  pendingCount: number;
  nextDueAt: string | null;
  createdAt: string;
}

export interface ProjectsListClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  pendingReviewCount?: number;
  projects: ManagedProjectSummary[];
  loadError?: boolean;
}

export function ProjectsListClient({
  userName,
  userEmail,
  authorizedRoles,
  pendingReviewCount = 0,
  projects,
  loadError = false,
}: ProjectsListClientProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<ManagedProjectSummary | null>(null);
  const [archiving, setArchiving] = React.useState<ManagedProjectSummary | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editCode, setEditCode] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<"active" | "completed" | "archived">("active");
  const [editNameError, setEditNameError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [modalError, setModalError] = React.useState<string | null>(null);

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.code ?? "").toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, search]);

  const counts = React.useMemo(
    () => ({
      all: projects.length,
      active: projects.filter((p) => p.status === "active").length,
      completed: projects.filter((p) => p.status === "completed").length,
      archived: projects.filter((p) => p.status === "archived").length,
    }),
    [projects]
  );

  const hasFilters = statusFilter !== "all" || search.trim().length > 0;

  const openEdit = (p: ManagedProjectSummary) => {
    setEditing(p);
    setEditName(p.name);
    setEditCode(p.code ?? "");
    setEditDescription(p.description ?? "");
    setEditStatus(p.status);
    setEditNameError(null);
    setError(null);
    setModalError(null);
  };

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || saving) return;

    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      setEditNameError("Project name must be at least 2 characters.");
      return;
    }

    setSaving(true);
    setError(null);
    setModalError(null);
    setEditNameError(null);
    try {
      const res = await fetch(`/api/projects/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          code: editCode.trim() || null,
          description: editDescription.trim() || null,
          status: editStatus,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setModalError(json?.message ?? "Could not save project changes.");
        return;
      }
      setEditing(null);
      router.refresh();
    } catch {
      setModalError("Network error while updating project. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveConfirm() {
    if (!archiving || saving) return;
    setSaving(true);
    setError(null);
    setModalError(null);
    try {
      const res = await fetch(`/api/projects/${archiving.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "archived" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setModalError(json?.message ?? "Could not archive this project.");
        return;
      }
      setArchiving(null);
      router.refresh();
    } catch {
      setModalError("Network error while archiving project. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ManagerShell
      pageTitle="Projects & Sites"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <ManagerActionButton
          size="sm"
          tone="amber"
          beam
          shimmer
          magnetic
          onClick={() => setCreateOpen(true)}
          aria-label="New Project"
          className="min-h-[38px] min-w-[38px] px-2.5 sm:min-h-[40px] sm:px-3.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
        </ManagerActionButton>
      }
    >
      <div className="flex flex-col gap-6">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Your project list may be incomplete right now. Try refreshing in
                a moment.
              </span>
              <ManagerActionButton
                tone="glass"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </ManagerActionButton>
            </div>
          </Alert>
        )}

        <div className="manager-section-panel p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-0.5">
              <h2 className="font-headline text-lg font-bold text-[#102A43]">
                Your Projects
              </h2>
              <p className="text-xs text-[#486581]">
                {visible.length === projects.length
                  ? `Showing all ${pluralize(projects.length, "project")}`
                  : `Showing ${visible.length} of ${pluralize(projects.length, "project")}`}
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative flex h-10 items-center sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[#627D98]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search projects..."
                  aria-label="Search projects"
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] pr-3 pl-9 text-xs font-medium text-[#102A43] placeholder:text-[#627D98] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <ManagerSlidingTabs
                  ariaLabel="Filter projects by status"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={(
                    ["all", "active", "completed", "archived"] as const
                  ).map((tab) => ({
                    value: tab,
                    label:
                      tab === "all" ? "All" : formatProjectStatusLabel(tab),
                    count: counts[tab],
                  }))}
                />
                {(statusFilter !== "all" || search.trim() !== "") && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setSearch("");
                    }}
                    className="manager-btn-tertiary h-10 px-2.5 text-xs text-[#0F766E] hover:bg-[#E6F4F2]/70 cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {visible.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title={
              projects.length === 0
                ? "No projects yet"
                : statusFilter === "archived" && !search.trim()
                ? "No archived projects"
                : "No matching projects"
            }
            description={
              projects.length === 0
                ? "Create your first project to add sites, set due dates, and invite your team."
                : statusFilter === "archived" && !search.trim()
                ? "Archived projects keep all photos and history here."
                : "Try clearing your search or choosing another status filter."
            }
            action={
              projects.length === 0 ? (
                <ManagerActionButton
                  tone="amber"
                  beam
                  shimmer
                  magnetic
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create Your First Project
                </ManagerActionButton>
              ) : hasFilters ? (
                <ManagerActionButton
                  tone="glass"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </ManagerActionButton>
              ) : undefined
            }
          />
        ) : (
          <div
            className={
              visible.length === 1
                ? "grid max-w-xl grid-cols-1 gap-5"
                : visible.length === 2 || visible.length === 4
                ? "grid grid-cols-1 gap-5 md:grid-cols-2"
                : "grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
            }
          >
            {visible.map((p) => {
              const pct =
                p.milestoneCount > 0
                  ? Math.round((p.approvedCount / p.milestoneCount) * 100)
                  : 0;
              return (
                <article
                  key={p.id}
                  className={`manager-project-card flex h-full flex-col justify-between gap-4 border-t-[3px] p-5 ${
                    p.status === "active"
                      ? "border-t-[#0F766E]"
                      : p.status === "completed"
                      ? "border-t-[#102A43]"
                      : "border-t-[#94A3B8]"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        tone={
                          p.status === "active"
                            ? "verified"
                            : p.status === "completed"
                            ? "info"
                            : "neutral"
                        }
                      >
                        {formatProjectStatusLabel(p.status)}
                      </Badge>
                      {p.code && (
                        <span className="telemetry rounded-md border border-[#E6ECF2] bg-[#F8FAFC] px-2 py-0.5 text-xs font-semibold text-[#486581]">
                          {p.code}
                        </span>
                      )}
                    </div>

                    <div>
                      <Link
                        href={`/manager/projects/${p.id}`}
                        className="font-headline text-base font-bold leading-snug text-[#102A43] transition-colors hover:text-[#0F766E]"
                      >
                        {p.name}
                      </Link>
                      {p.description && (
                        <p
                          title={p.description}
                          className="mt-1 line-clamp-1 text-sm leading-relaxed text-[#486581]"
                        >
                          {p.description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#486581]">
                          {p.approvedCount} of {pluralize(p.milestoneCount, "milestone")} approved
                        </span>
                        <span className="telemetry font-semibold text-[#102A43]">
                          {pct}%
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${p.name} completion`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="manager-progress-track h-2.5 w-full"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            pct === 100 && p.milestoneCount > 0
                              ? "bg-[#0F766E]"
                              : "bg-[#102A43]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#627D98]">
                      <span className="telemetry font-medium text-[#486581]">
                        {pluralize(p.siteCount, "site")}
                        {p.pendingCount > 0
                          ? ` · ${p.pendingCount} awaiting review`
                          : ""}
                      </span>
                      {p.nextDueAt ? (
                        <span className="inline-flex items-center gap-1 telemetry font-medium text-[#334E68]">
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          <LocalDateTime
                            iso={p.nextDueAt}
                            variant="shortDate"
                            prefix="Next "
                          />
                        </span>
                      ) : p.milestoneCount > 0 && p.approvedCount === p.milestoneCount ? (
                        <span className="font-semibold text-[#0F766E]">
                          All milestones approved
                        </span>
                      ) : (
                        <span>No upcoming due date</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#E6ECF2] pt-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="manager-btn-tertiary min-h-[36px] px-2.5 text-[#334E68] hover:bg-[#F1F5F9] hover:text-[#102A43] cursor-pointer"
                      >
                        Edit
                      </button>
                      {p.status !== "archived" && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalError(null);
                            setArchiving(p);
                          }}
                          className="manager-btn-danger-outline min-h-[36px] rounded-lg px-2.5 text-xs cursor-pointer"
                        >
                          Archive
                        </button>
                      )}
                    </div>
                    <Link
                      href={`/manager/projects/${p.id}`}
                      className="manager-btn-navy manager-btn-shimmer inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
                    >
                      <span>Manage Project</span>
                      <ArrowRight
                        className="manager-arrow-right h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <CreateProjectModal open={createOpen} onClose={() => setCreateOpen(false)} />

      {/* Edit Project Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (saving) return;
          setEditing(null);
          setModalError(null);
          setEditNameError(null);
        }}
        title="Edit Project"
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={saving}
              onClick={() => {
                setEditing(null);
                setModalError(null);
                setEditNameError(null);
              }}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              type="submit"
              form="edit-project-form"
              tone="amber"
              shimmer
              loading={saving}
              loadingLabel="Saving..."
            >
              Save Changes
            </ManagerActionButton>
          </>
        }
      >
        <form id="edit-project-form" onSubmit={handleEditSave} className="space-y-4">
          {modalError && <Alert tone="danger">{modalError}</Alert>}
          <Input
            label="Project Name"
            required
            value={editName}
            error={editNameError ?? undefined}
            onChange={(e) => {
              setEditName(e.target.value);
              if (editNameError) setEditNameError(null);
            }}
          />
          <Input
            label="Short code (optional)"
            value={editCode}
            onChange={(e) => setEditCode(e.target.value)}
            placeholder="e.g. SG-250"
            telemetry
          />
          <Textarea
            label="Description (Optional)"
            rows={3}
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            placeholder="Short summary of the work for your team."
          />
          <Select
            label="Project Status"
            value={editStatus}
            onChange={(e) =>
              setEditStatus(e.target.value as "active" | "completed" | "archived")
            }
            options={[
              { value: "active", label: "Active" },
              { value: "completed", label: "Completed" },
              { value: "archived", label: "Archived" },
            ]}
          />
        </form>
      </Modal>

      {/* Destructive Archive Confirmation Dialog */}
      <Modal
        open={Boolean(archiving)}
        onClose={() => {
          if (saving) return;
          setArchiving(null);
          setModalError(null);
        }}
        title="Archive Project?"
        description="Archived projects keep all photos and decision history, and pause active field submissions."
        maxWidthClass="max-w-sm"
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={saving}
              onClick={() => {
                setArchiving(null);
                setModalError(null);
              }}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              tone="danger"
              loading={saving}
              loadingLabel="Archiving..."
              onClick={handleArchiveConfirm}
            >
              Archive Project
            </ManagerActionButton>
          </>
        }
      >
        <div className="space-y-3">
          {modalError && <Alert tone="danger">{modalError}</Alert>}
          <p className="text-sm text-ink-secondary">
            Are you sure you want to archive{" "}
            <span className="font-semibold text-ink">{archiving?.name}</span>?
          </p>
        </div>
      </Modal>
    </ManagerShell>
  );
}
