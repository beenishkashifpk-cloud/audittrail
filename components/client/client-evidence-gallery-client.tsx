"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Search,
} from "lucide-react";
import { ClientShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  LocalDateTime,
} from "@/components/ui";
import { formatClientPlural } from "@/lib/domain/client-labels";
import type { ClientApprovedEvidenceItem } from "@/lib/domain/client-portal";

export interface ClientEvidenceGalleryClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  projects: Array<{
    id: string;
    name: string;
    code: string | null;
    sites: Array<{ id: string; name: string }>;
  }>;
  initialEvidence: ClientApprovedEvidenceItem[];
  initialProjectId?: string;
}

export function ClientEvidenceGalleryClient({
  userName,
  userEmail,
  authorizedRoles,
  projects,
  initialEvidence,
  initialProjectId = "",
}: ClientEvidenceGalleryClientProps) {
  const [evidence, setEvidence] = React.useState(initialEvidence);
  const [projectId, setProjectId] = React.useState(initialProjectId);
  const [siteId, setSiteId] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = React.useState<Record<string, boolean>>({});

  const visibleEvidence = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return evidence;
    return evidence.filter(
      (item) =>
        item.milestoneTitle.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q) ||
        item.siteName.toLowerCase().includes(q)
    );
  }, [evidence, search]);

  const groupedEvidence = React.useMemo(() => {
    const groups = new Map<
      string,
      { projectId: string; projectName: string; items: ClientApprovedEvidenceItem[] }
    >();
    for (const item of visibleEvidence) {
      const existing = groups.get(item.projectId);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(item.projectId, {
          projectId: item.projectId,
          projectName: item.projectName,
          items: [item],
        });
      }
    }
    return Array.from(groups.values());
  }, [visibleEvidence]);

  const availableSites = React.useMemo(() => {
    if (!projectId) {
      return projects.flatMap((p) => p.sites);
    }
    return projects.find((p) => p.id === projectId)?.sites ?? [];
  }, [projects, projectId]);

  const refreshGallery = React.useCallback(
    async (nextProjectId?: string, nextSiteId?: string) => {
      const targetProj =
        nextProjectId !== undefined ? nextProjectId : projectId;
      const targetSite = nextSiteId !== undefined ? nextSiteId : siteId;
      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams();
        if (targetProj) params.set("projectId", targetProj);
        if (targetSite) params.set("siteId", targetSite);
        const qs = params.toString();
        const res = await fetch(
          `/api/client/evidence${qs ? `?${qs}` : ""}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setLoadError(
            json?.message ?? "Could not refresh approved photos right now."
          );
          return;
        }
        setEvidence(json.data.evidence ?? []);
        setBrokenImageIds({});
      } catch {
        setLoadError(
          "Could not load photos right now. Check your connection and try again."
        );
      } finally {
        setLoading(false);
      }
    },
    [projectId, siteId]
  );

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
                Approved Photos
              </h1>
              <Badge tone="verified">
                <Eye className="h-3 w-3" aria-hidden="true" />
                View only
              </Badge>
            </div>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => void refreshGallery()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reload</span>
          </Button>
        </div>

        {loadError && <Alert tone="danger">{loadError}</Alert>}

        {/* Filters */}
        {projects.length > 0 && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)] sm:grid-cols-3">
            <div>
              <label
                htmlFor="client-gallery-search"
                className="mb-1 block text-xs font-semibold text-ink-secondary"
              >
                Search
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  id="client-gallery-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks or sites..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-canvas pr-3 pl-8 text-xs text-ink placeholder:text-ink-muted transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="client-gallery-project"
                className="mb-1 block text-xs font-semibold text-ink-secondary"
              >
                Project
              </label>
              <select
                id="client-gallery-project"
                value={projectId}
                onChange={(e) => {
                  const val = e.target.value;
                  setProjectId(val);
                  setSiteId("");
                  void refreshGallery(val, "");
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-canvas px-3 text-xs text-ink transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
              >
                <option value="">My Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.code ? ` (${p.code})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="client-gallery-site"
                className="mb-1 block text-xs font-semibold text-ink-secondary"
              >
                Site
              </label>
              <select
                id="client-gallery-site"
                value={siteId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSiteId(val);
                  void refreshGallery(projectId, val);
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-canvas px-3 text-xs text-ink transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
              >
                <option value="">All Sites</option>
                {availableSites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {visibleEvidence.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-secondary">
              Showing {formatClientPlural(visibleEvidence.length, "approved photo")}
            </p>
            {(search.trim() || projectId || siteId) && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setProjectId("");
                  setSiteId("");
                  void refreshGallery("", "");
                }}
                className="text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {visibleEvidence.length === 0 ? (
          <EmptyState
            icon={<ImageIcon className="h-5 w-5" />}
            title={
              evidence.length === 0
                ? "No approved photos yet"
                : "No photos match. Clear filters."
            }
            description={
              evidence.length === 0
                ? "Photos appear here once your Project Manager reviews and approves completed work."
                : "Try clearing your search or choosing another project or site."
            }
            action={
              evidence.length === 0 ? (
                <Link
                  href="/client"
                  className="client-btn-navy inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold"
                >
                  Back to Overview
                </Link>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setProjectId("");
                    setSiteId("");
                    void refreshGallery("", "");
                  }}
                >
                  Clear filters
                </Button>
              )
            }
          />
        ) : (
          <div className="space-y-6">
            {groupedEvidence.map((group) => (
              <section key={group.projectId} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
                  <h2 className="font-headline text-base font-semibold text-ink">
                    {group.projectName}
                  </h2>
                  <span className="telemetry text-xs text-ink-muted">
                    {formatClientPlural(group.items.length, "photo")}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((item) => (
                    <Link
                      key={item.submissionId}
                      href={`/client/evidence/${item.submissionId}`}
                      className="client-card-interactive group flex flex-col overflow-hidden"
                    >
                      <div className="relative h-52 w-full overflow-hidden bg-canvas">
                        {item.signedImageUrl && !brokenImageIds[item.submissionId] ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.signedImageUrl}
                            alt={`Approved photo for ${item.milestoneTitle}`}
                            onError={() =>
                              setBrokenImageIds((prev) => ({
                                ...prev,
                                [item.submissionId]: true,
                              }))
                            }
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center p-4 text-center text-xs text-ink-muted">
                            Tap to load photo
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-accent">
                            {item.siteName}
                          </p>
                          <h3 className="font-headline text-base font-semibold text-ink group-hover:text-accent">
                            {item.milestoneTitle}
                          </h3>
                          <p className="telemetry text-xs text-ink-muted">
                            <LocalDateTime
                              iso={item.approvedAt ?? item.receivedAt}
                              variant="date"
                              prefix="Approved "
                            />
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-200/80 pt-3">
                          <Badge tone="verified">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </Badge>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                            View Photo
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </ClientShell>
  );
}
