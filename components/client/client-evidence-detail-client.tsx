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
  DuplicateStatusPill,
  LocalDateTime,
  LocationStatusPill,
  Modal,
} from "@/components/ui";
import {
  formatClientDistanceCompact,
  formatClientImageFormat,
} from "@/lib/domain/client-labels";
import {
  formatFriendlyTimezone,
  sanitizeUserFacingDescription,
} from "@/lib/domain/display-text";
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
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    try {
      const res = await fetch(`/api/client/evidence/${detail.submissionId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRefreshError(
          json?.message ?? "Could not refresh this photo right now."
        );
        return;
      }
      setDetail(json.data as ClientApprovedEvidenceDetail);
      setImageBroken(false);
    } catch {
      setRefreshError(
        "Could not refresh this photo right now. Check your connection and try again."
      );
    } finally {
      setRefreshing(false);
    }
  }

  const safeTaskDescription = sanitizeUserFacingDescription(
    detail.milestoneDescription
  );

  return (
    <ClientShell
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/client/evidence"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-subtle"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Approved Photos
            </Link>
            <Badge tone="verified">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Approved
            </Badge>
          </div>

          <Badge tone="neutral">
            <Eye className="h-3 w-3" aria-hidden="true" />
            View Only
          </Badge>
        </div>

        {refreshError && <Alert tone="danger">{refreshError}</Alert>}

        <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Approved Photo Viewer */}
          <div className="space-y-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)] lg:col-span-7">
            <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-canvas">
              {detail.signedImageUrl && !imageBroken ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={detail.signedImageUrl}
                    alt={`Approved photo for ${detail.milestoneTitle}`}
                    onError={() => setImageBroken(true)}
                    className="max-h-[460px] w-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg bg-navy/85 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-navy cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                    View Full Size
                  </button>
                </>
              ) : (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-ink-muted">
                    <ImageOff className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="text-xs text-ink-secondary">
                    {detail.signedUrlError ?? "Tap Reload photo to view."}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={refreshing}
                    onClick={() => void refreshSignedDetail()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reload photo
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
              <span className="telemetry">
                {detail.imageWidth} &times; {detail.imageHeight}px ·{" "}
                {formatClientImageFormat(detail.mimeType)}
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
                Reload photo
              </button>
            </div>
          </div>

          {/* Photo Details Card */}
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-5">
            <div>
              <p className="text-xs font-semibold text-accent">
                {detail.projectName}
                {detail.projectCode ? ` (${detail.projectCode})` : ""}
              </p>
              <h1 className="mt-1 font-headline text-xl font-bold text-ink">
                {detail.milestoneTitle}
              </h1>
              {safeTaskDescription && (
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  {safeTaskDescription}
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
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
                  <span className="text-ink-secondary">Address</span>
                  <span className="text-right text-ink">
                    {detail.siteAddress}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Time Zone</span>
                <span className="telemetry text-ink">
                  {formatFriendlyTimezone(detail.siteTimezone)}
                </span>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-ink">
                <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                Dates
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Due date</span>
                <LocalDateTime
                  iso={detail.milestoneDueAt}
                  variant="dateTime"
                  timeZone={detail.siteTimezone}
                  className="telemetry text-ink"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Sent on</span>
                <LocalDateTime
                  iso={detail.receivedAt}
                  variant="dateTime"
                  className="telemetry text-ink"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Approved On</span>
                {detail.approvedAt ? (
                  <LocalDateTime
                    iso={detail.approvedAt}
                    variant="dateTime"
                    className="telemetry font-semibold text-verified"
                  />
                ) : (
                  <span className="telemetry font-semibold text-verified">
                    Approved
                  </span>
                )}
              </div>
            </div>

            {/* Optional details shown only if enabled by the Project Manager */}
            {(detail.locationStatus !== null || detail.duplicateStatus !== null) && (
              <div className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
                <p className="font-semibold text-ink">Additional Details</p>
                {detail.locationStatus && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Location</span>
                    <LocationStatusPill status={detail.locationStatus} />
                  </div>
                )}
                {detail.distanceFromSiteMeters !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Distance</span>
                    <span className="telemetry text-ink">
                      {formatClientDistanceCompact(detail.distanceFromSiteMeters)}
                    </span>
                  </div>
                )}
                {detail.duplicateStatus !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Repeat photo</span>
                    <DuplicateStatusPill status={detail.duplicateStatus} />
                  </div>
                )}
              </div>
            )}

            <p className="border-t border-slate-200/80 pt-3 text-xs leading-relaxed text-ink-muted">
              View only. Approved photos only.
            </p>
          </div>
        </section>
      </div>

      <Modal
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title={`Approved Photo — ${detail.milestoneTitle}`}
        description={`${detail.projectName} · ${detail.siteName}`}
        maxWidthClass="max-w-4xl"
      >
        {detail.signedImageUrl && !imageBroken ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={detail.signedImageUrl}
            alt={`Full-size approved photo for ${detail.milestoneTitle}`}
            onError={() => setImageBroken(true)}
            className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
          />
        ) : (
          <p className="text-xs text-ink-secondary">Photo preview unavailable.</p>
        )}
      </Modal>
    </ClientShell>
  );
}
