"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  RefreshCw,
} from "lucide-react";
import { ClientShell } from "@/components/layout";
import { Alert, Badge, Button, EmptyState } from "@/components/ui";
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
}

export function ClientEvidenceGalleryClient({
  userName,
  userEmail,
  authorizedRoles,
  projects,
  initialEvidence,
}: ClientEvidenceGalleryClientProps) {
  const [evidence, setEvidence] = React.useState(initialEvidence);
  const [projectId, setProjectId] = React.useState("");
  const [siteId, setSiteId] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [brokenImageIds, setBrokenImageIds] = React.useState<Record<string, boolean>>({});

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
                Approved Work Only
              </Badge>
            </div>
            <p className="mt-1 text-sm text-ink-secondary">
              Browse finished work photos reviewed and approved by your Project
              Manager.
            </p>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => void refreshGallery()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh Photos</span>
          </Button>
        </div>

        {loadError && <Alert tone="danger">{loadError}</Alert>}

        {/* Filters */}
        {projects.length > 0 && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)] sm:grid-cols-2">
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
                <option value="">All Projects</option>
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

        {evidence.length > 0 && (
          <p className="text-xs font-medium text-ink-secondary">
            Showing {formatClientPlural(evidence.length, "approved photo")}
          </p>
        )}

        {evidence.length === 0 ? (
          <EmptyState
            icon={<ImageIcon className="h-5 w-5" />}
            title="No approved photos yet"
            description="Photos appear here once your Project Manager reviews and approves completed work."
            action={
              <Link
                href="/client"
                className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Back to Overview
              </Link>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {evidence.map((item) => (
              <Link
                key={item.submissionId}
                href={`/client/evidence/${item.submissionId}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-surface shadow-[var(--shadow-card)] transition-colors hover:border-accent"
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
                      Photo preview expired — open to refresh
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-accent">
                      {item.projectName} · {item.siteName}
                    </p>
                    <h2 className="font-headline text-base font-semibold text-ink group-hover:text-accent">
                      {item.milestoneTitle}
                    </h2>
                    <p className="telemetry text-[11px] text-ink-muted">
                      Submitted{" "}
                      <span suppressHydrationWarning>
                        {new Date(item.receivedAt).toLocaleDateString()}
                      </span>{" "}
                      · Approved{" "}
                      <span suppressHydrationWarning>
                        {new Date(
                          item.approvedAt ?? item.receivedAt
                        ).toLocaleDateString()}
                      </span>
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
        )}
      </div>
    </ClientShell>
  );
}
