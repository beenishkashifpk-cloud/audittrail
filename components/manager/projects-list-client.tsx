"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderKanban, Plus } from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Modal,
  Select,
} from "@/components/ui";
import { CreateProjectModal } from "./create-project-modal";

export interface ManagedProjectSummary {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: "active" | "completed" | "archived";
  siteCount: number;
  milestoneCount: number;
  approvedCount: number;
  createdAt: string;
}

export interface ProjectsListClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  projects: ManagedProjectSummary[];
}

export function ProjectsListClient({
  userName,
  userEmail,
  authorizedRoles,
  projects,
}: ProjectsListClientProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [editing, setEditing] = React.useState<ManagedProjectSummary | null>(null);
  const [archiving, setArchiving] = React.useState<ManagedProjectSummary | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<"active" | "completed" | "archived">("active");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [modalError, setModalError] = React.useState<string | null>(null);

  const visible = projects.filter(
    (p) => statusFilter === "all" || p.status === statusFilter
  );

  const openEdit = (p: ManagedProjectSummary) => {
    setEditing(p);
    setEditName(p.name);
    setEditStatus(p.status);
    setError(null);
    setModalError(null);
  };

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    setModalError(null);
    try {
      const res = await fetch(`/api/projects/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), status: editStatus }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setModalError(json?.message ?? "Failed to update project.");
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
    if (!archiving) return;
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
        setModalError(json?.message ?? "Failed to archive project.");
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
      pageTitle="Projects, Sites & Milestones"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      headerAction={
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Project
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-lg font-semibold text-ink">
              Managed Projects
            </h2>
            <p className="text-xs text-ink-secondary">
              Select a project to configure site GPS geofences, milestones,
              worker assignments, and policies.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["all", "active", "completed", "archived"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? "bg-accent text-white"
                    : "border border-border bg-surface text-ink-secondary hover:bg-subtle"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {visible.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title="No projects found"
            description="Create a project to start adding construction or solar sites, geofence radii, and verifiable milestones."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create Your First Project
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visible.map((p) => (
              <article
                key={p.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-elevated)]"
              >
                <div className="space-y-2.5">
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
                      {p.status[0].toUpperCase() + p.status.slice(1)}
                    </Badge>
                    {p.code && (
                      <span className="telemetry text-xs text-ink-muted">
                        {p.code}
                      </span>
                    )}
                  </div>

                  <div>
                    <Link
                      href={`/manager/projects/${p.id}`}
                      className="font-headline text-base font-semibold text-ink hover:text-accent"
                    >
                      {p.name}
                    </Link>
                    {p.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-ink-secondary">
                        {p.description}
                      </p>
                    )}
                  </div>

                  <p className="telemetry text-xs text-ink-secondary">
                    {p.siteCount} site(s) · {p.milestoneCount} milestone(s) ·{" "}
                    {p.approvedCount} approved
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="font-semibold text-accent hover:underline cursor-pointer"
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
                        className="font-semibold text-danger hover:underline cursor-pointer"
                      >
                        Archive
                      </button>
                    )}
                  </div>
                  <Link
                    href={`/manager/projects/${p.id}`}
                    className="rounded-md bg-subtle px-2.5 py-1.5 font-semibold text-ink hover:bg-border/60"
                  >
                    Open Workspace &rarr;
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <CreateProjectModal open={createOpen} onClose={() => setCreateOpen(false)} />

      {/* Edit Project Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => {
          setEditing(null);
          setModalError(null);
        }}
        title="Edit Project Details"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(null);
                setModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" form="edit-project-form" loading={saving}>
              Save Project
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
            onChange={(e) => setEditName(e.target.value)}
          />
          <Select
            label="Status"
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

      {/* Destructive Archive Confirmation Dialog (Stitch v2 requirement) */}
      <Modal
        open={Boolean(archiving)}
        onClose={() => {
          setArchiving(null);
          setModalError(null);
        }}
        title="Archive Project?"
        description="Archived projects retain all historical evidence and audit logs but stop active field workflows."
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setArchiving(null);
                setModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={handleArchiveConfirm}>
              Confirm Archive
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
