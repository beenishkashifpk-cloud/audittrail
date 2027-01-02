"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  FolderKanban,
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
      if (typeof window !== "undefined") {
        const urlUrl = targetProj
          ? `/client/evidence?projectId=${encodeURIComponent(targetProj)}`
          : "/client/evidence";
        window.history.replaceState(null, "", urlUrl);
      }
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-headline text-2xl font-bold tracking-tight text-[#102A43]">
                Approved Photos
              </h1>
              <Badge tone="verified">
                <Eye className="h-3 w-3" aria-hidden="true" />
                View only
              </Badge>
            </div>
            <p className="text-sm text-[#52677D]">
              Completed site photos reviewed and approved by your Project Manager.
            </p>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => void refreshGallery()}
            className="min-h-[40px] shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reload</span>
          </Button>
        </div>

        {loadError && <Alert tone="danger">{loadError}</Alert>}

        {/* Filters */}
        {projects.length > 0 && (
          <div className="client-card grid grid-cols-1 gap-3.5 p-4 sm:grid-cols-3 sm:p-5">
            <div>
              <label
                htmlFor="client-gallery-search"
                className="mb-1.5 block text-xs font-semibold text-[#334E68]"
              >
                Search
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[#52677D]"
                  aria-hidden="true"
                />
                <input
                  id="client-gallery-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks or sites..."
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pr-3 pl-9 text-sm text-[#102A43] placeholder:text-[#52677D] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="client-gallery-project"
                className="mb-1.5 block text-xs font-semibold text-[#334E68]"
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
                className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:outline-none"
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
                className="mb-1.5 block text-xs font-semibold text-[#334E68]"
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
                className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:outline-none"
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
            <p className="text-sm font-medium text-[#52677D]">
              Showing {formatClientPlural(visibleEvidence.length, "approved photo")}
              {groupedEvidence.length > 1
                ? ` across ${formatClientPlural(groupedEvidence.length, "project")}`
                : ""}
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
                className="inline-flex min-h-[36px] items-center rounded-lg border border-[#D9E2EC] bg-white px-3 py-1 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7] cursor-pointer"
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
          <div className="space-y-8">
            {groupedEvidence.map((group) => (
              <section key={group.projectId} className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9E2EC] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <FolderKanban className="h-4 w-4 text-[#102A43]" aria-hidden="true" />
                    <h2 className="font-headline text-lg font-bold text-[#102A43]">
                      {group.projectName}
                    </h2>
                    <span className="telemetry rounded-full bg-[#EDF2F7] px-2.5 py-0.5 text-xs font-semibold text-[#334E68]">
                      {formatClientPlural(group.items.length, "photo")}
                    </span>
                  </div>
                  <Link
                    href={`/client?projectId=${encodeURIComponent(group.projectId)}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap"
                  >
                    <span>Project overview</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((item) => (
                    <Link
                      key={item.submissionId}
                      href={`/client/evidence/${item.submissionId}`}
                      className="client-card-interactive group flex flex-col overflow-hidden"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EDF2F7]">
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
                          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-[#52677D]">
                            <ImageIcon className="h-5 w-5 text-[#52677D]" aria-hidden="true" />
                            <span>Tap to view photo</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-[#0F766E]">
                            {item.siteName}
                          </p>
                          <h3 className="font-headline text-base font-bold text-[#102A43] group-hover:text-[#0F766E]">
                            {item.milestoneTitle}
                          </h3>
                          <p className="telemetry text-xs font-medium text-[#52677D]">
                            <LocalDateTime
                              iso={item.approvedAt ?? item.receivedAt}
                              variant="date"
                              prefix="Approved "
                            />
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-[#D9E2EC] pt-3">
                          <Badge tone="verified">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Approved
                          </Badge>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
                            View Photo
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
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
