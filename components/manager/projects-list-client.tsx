"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, FolderKanban, Plus, RefreshCw, Search } from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";
import {
  formatProjectStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";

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
        <Button
          size="sm"
          onClick={() => setCreateOpen(true)}
          aria-label="New Project"
          className="manager-btn-amber min-h-[38px] min-w-[38px] border-0 px-2.5 text-[#102A43] sm:min-h-[40px] sm:px-3.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
        </Button>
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
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </Alert>
        )}

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="font-headline text-lg font-semibold text-ink">
              Your Projects
            </h2>
            <p className="text-xs text-ink-secondary">
              Open a project to manage sites, milestones, team members, and
              project settings.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative flex items-center sm:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search projects"
                className="h-9 w-full rounded-lg border border-slate-200 bg-surface pr-3 pl-8 text-xs text-ink placeholder:text-ink-muted transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["all", "active", "completed", "archived"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={statusFilter === tab}
                  onClick={() => setStatusFilter(tab)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === tab
                      ? "bg-[#102A43] text-white"
                      : "border border-[#D9E2EC] bg-white text-ink-secondary hover:bg-[#EDF2F7] hover:text-ink"
                  }`}
                >
                  <span>{tab === "all" ? "All" : formatProjectStatusLabel(tab)}</span>
                  <span
                    className={`telemetry rounded-full px-1.5 py-0.5 text-xs ${
                      statusFilter === tab
                        ? "bg-[#F4B740] text-[#102A43]"
                        : "bg-[#F5F7FA] text-ink-muted"
                    }`}
                  >
                    {counts[tab]}
                  </span>
                </button>
              ))}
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
                : "No matching projects"
            }
            description={
              projects.length === 0
                ? "Create your first project to add sites, set due dates, and invite your team."
                : "Try clearing your search or choosing another status filter."
            }
            action={
              projects.length === 0 ? (
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create Your First Project
                </Button>
              ) : hasFilters ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div
            className={
              visible.length === 1
                ? "grid max-w-xl grid-cols-1 gap-4"
                : "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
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
                  className={`manager-card-interactive flex flex-col justify-between gap-4 border-t-2 p-5 ${
                    p.status === "active"
                      ? "border-t-[#0F766E]"
                      : p.status === "completed"
                      ? "border-t-[#102A43]"
                      : "border-t-[#BCCCDC]"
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
                        <span className="telemetry rounded-md bg-subtle px-2 py-0.5 text-xs font-medium text-ink-secondary">
                          {p.code}
                        </span>
                      )}
                    </div>

                    <div>
                      <Link
                        href={`/manager/projects/${p.id}`}
                        className="font-headline text-base font-semibold text-ink transition-colors hover:text-[#0F766E]"
                      >
                        {p.name}
                      </Link>
                      {p.description ? (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                          {p.description}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-ink-muted">
                          No description added yet.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink-secondary">
                          {p.approvedCount} of {pluralize(p.milestoneCount, "milestone")} approved
                        </span>
                        <span className="telemetry font-semibold text-ink">
                          {pct}%
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${p.name} completion`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="manager-progress-track h-2 w-full"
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

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                      <span className="telemetry">
                        {pluralize(p.siteCount, "site")}
                        {p.pendingCount > 0
                          ? ` · ${p.pendingCount} awaiting review`
                          : ""}
                      </span>
                      {p.nextDueAt && (
                        <span
                          suppressHydrationWarning
                          className="inline-flex items-center gap-1 telemetry text-ink-secondary"
                        >
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          Next{" "}
                          {new Date(p.nextDueAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "2-digit",
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="font-semibold text-ink-secondary transition-colors hover:text-[#102A43] cursor-pointer"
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
                          className="font-semibold text-danger transition-colors hover:underline cursor-pointer"
                        >
                          Archive
                        </button>
                      )}
                    </div>
                    <Link
                      href={`/manager/projects/${p.id}`}
                      className="manager-btn-navy inline-flex min-h-[34px] items-center rounded-lg px-3.5 py-1.5"
                    >
                      Manage Project &rarr;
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
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setEditing(null);
                setModalError(null);
                setEditNameError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="edit-project-form" loading={saving}>
              Save Changes
            </Button>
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
            label="Project Code (Optional)"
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
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setArchiving(null);
                setModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={handleArchiveConfirm}>
              Archive Project
            </Button>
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
