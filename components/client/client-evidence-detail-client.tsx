"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Expand,
  Eye,
  ImageOff,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { ClientShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  LocationStatusPill,
  Modal,
} from "@/components/ui";
import type { ClientApprovedEvidenceDetail } from "@/lib/domain/client-portal";
import { cn } from "@/lib/utils/cn";

export interface ClientEvidenceDetailClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  initialDetail: ClientApprovedEvidenceDetail;
}

export function ClientEvidenceDetailClient({
  userName,
  userEmail,
  authorizedRoles,
  initialDetail,
}: ClientEvidenceDetailClientProps) {
  const [detail, setDetail] = React.useState(initialDetail);
  const [imageBroken, setImageBroken] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = React.useState(false);

  async function refreshSignedDetail() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const res = await fetch(`/api/client/evidence/${detail.submissionId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRefreshError(
          json?.message ?? "Unable to refresh this protected photo link right now."
        );
        return;
      }
      setDetail(json.data as ClientApprovedEvidenceDetail);
      setImageBroken(false);
    } catch {
      setRefreshError(
        "Network error while refreshing this photo link. Please retry."
      );
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/client/evidence"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Approved Gallery
            </Link>
            <Badge tone="verified">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Manager-Approved Evidence
            </Badge>
          </div>

          <Badge tone="neutral">
            <Eye className="h-3 w-3" aria-hidden="true" />
            Read-Only Record
          </Badge>
        </div>

        {refreshError && <Alert tone="danger">{refreshError}</Alert>}

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Private Short-Lived Signed Photo Preview */}
          <div className="rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] space-y-3 lg:col-span-7">
            <div className="relative overflow-hidden rounded-lg border border-border bg-canvas">
              {detail.signedImageUrl && !imageBroken ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={detail.signedImageUrl}
                    alt={`Approved milestone evidence for ${detail.milestoneTitle}`}
                    onError={() => setImageBroken(true)}
                    className="max-h-[460px] w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg bg-navy/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                    Inspect Full Size
                  </button>
                </>
              ) : (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ink-muted">
                    <ImageOff className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="text-xs text-ink-secondary">
                    {detail.signedUrlError ??
                      "Photo link expired for security. Click Refresh Photo to view again."}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={refreshing}
                    onClick={() => void refreshSignedDetail()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh Photo
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
              <span className="telemetry">
                {detail.imageWidth} &times; {detail.imageHeight}px ·{" "}
                {detail.mimeType}
              </span>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refreshSignedDetail()}
                className="inline-flex items-center gap-1 font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={cn("h-3 w-3", refreshing && "animate-spin")}
                  aria-hidden="true"
                />
                Refresh Photo
              </button>
            </div>
          </div>

          {/* Read-Only Metadata Card */}
          <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4 lg:col-span-5">
            <div>
              <p className="text-xs font-semibold text-accent">
                {detail.projectName}
                {detail.projectCode ? ` (${detail.projectCode})` : ""}
              </p>
              <h1 className="mt-1 font-headline text-xl font-bold text-ink">
                {detail.milestoneTitle}
              </h1>
              {detail.milestoneDescription && (
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  {detail.milestoneDescription}
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-ink">
                <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                Site Information
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Site</span>
                <span className="font-semibold text-ink">{detail.siteName}</span>
              </div>
              {detail.siteAddress && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Location</span>
                  <span className="text-right text-ink">
                    {detail.siteAddress}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Site Timezone</span>
                <span className="telemetry text-ink">{detail.siteTimezone}</span>
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-ink">
                <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                Verified Dates
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Milestone Due Date</span>
                <span suppressHydrationWarning className="telemetry text-ink">
                  {new Date(detail.milestoneDueAt).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Evidence Submitted</span>
                <span suppressHydrationWarning className="telemetry text-ink">
                  {new Date(detail.receivedAt).toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Manager Approved</span>
                <span
                  suppressHydrationWarning
                  className="telemetry font-semibold text-verified"
                >
                  {detail.approvedAt
                    ? new Date(detail.approvedAt).toLocaleString()
                    : "Approved"}
                </span>
              </div>
            </div>

            {/* Policy-gated optional signals (null by default unless Manager enabled) */}
            {(detail.locationStatus !== null || detail.duplicateStatus !== null) && (
              <div className="space-y-2 border-t border-border pt-3 text-xs">
                <p className="font-semibold text-ink">
                  Policy-Shared Verification Signals
                </p>
                {detail.locationStatus && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Geofence Status</span>
                    <LocationStatusPill status={detail.locationStatus} />
                  </div>
                )}
                {detail.distanceFromSiteMeters !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Distance to Site</span>
                    <span className="telemetry text-ink">
                      {detail.distanceFromSiteMeters}m
                    </span>
                  </div>
                )}
              </div>
            )}

            <Alert tone="info" title="Strict Read-Only Client Access">
              Client accounts inspect approved completion progress and verified
              deliverables only. Pending reviews, internal rejections, and edit
              controls are hidden and disabled by server permissions.
            </Alert>
          </div>
        </section>
      </div>

      <Modal
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title={`Approved Evidence — ${detail.milestoneTitle}`}
        description={`${detail.projectName} · ${detail.siteName}`}
        maxWidthClass="max-w-4xl"
      >
        {detail.signedImageUrl && !imageBroken ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={detail.signedImageUrl}
            alt={`Full resolution approved evidence for ${detail.milestoneTitle}`}
            onError={() => setImageBroken(true)}
            className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
          />
        ) : (
          <p className="text-xs text-ink-secondary">Image preview unavailable.</p>
        )}
      </Modal>
    </ClientShell>
  );
}
