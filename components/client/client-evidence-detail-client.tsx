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
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/client/evidence?projectId=${encodeURIComponent(detail.projectId)}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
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
          <div className="client-card space-y-3 p-4 sm:p-5 lg:col-span-7">
            <div className="relative overflow-hidden rounded-lg border border-[#D9E2EC] bg-[#F8FAFC]">
              {detail.signedImageUrl && !imageBroken ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={detail.signedImageUrl}
                    alt={`Approved photo for ${detail.milestoneTitle}`}
                    onError={() => setImageBroken(true)}
                    onClick={() => setZoomOpen(true)}
                    className="max-h-[480px] w-full cursor-zoom-in object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    className="absolute right-3 bottom-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#102A43]/90 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#102A43] cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5 text-[#F4B740]" aria-hidden="true" />
                    View Full Size
                  </button>
                </>
              ) : (
                <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EDF2F7] text-[#52677D]">
                    <ImageOff className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="text-sm text-[#334E68]">
                    {detail.signedUrlError ?? "Tap Reload photo to view."}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={refreshing}
                    onClick={() => void refreshSignedDetail()}
                    className="min-h-[40px]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reload photo
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52677D]">
              <span className="font-medium">
                Verified {formatClientImageFormat(detail.mimeType)} photo · Approved for client view
              </span>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void refreshSignedDetail()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold text-[#0F766E] hover:bg-[#EDF2F7] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
                  aria-hidden="true"
                />
                Reload photo
              </button>
            </div>
          </div>

          {/* Photo Details Card */}
          <div className="client-card space-y-5 border-t-[3px] border-t-[#102A43] p-5 sm:p-6 lg:col-span-5">
            <div>
              <Link
                href={`/client?projectId=${encodeURIComponent(detail.projectId)}`}
                className="inline-block text-xs font-semibold text-[#0F766E] hover:underline"
              >
                {detail.projectName}
                {detail.projectCode ? ` (${detail.projectCode})` : ""}
              </Link>
              <h1 className="mt-1 font-headline text-xl font-bold text-[#102A43]">
                {detail.milestoneTitle}
              </h1>
              {safeTaskDescription && (
                <p className="mt-2 text-sm leading-relaxed text-[#334E68]">
                  {safeTaskDescription}
                </p>
              )}
            </div>

            <div className="space-y-2.5 border-t border-[#D9E2EC] pt-4 text-sm">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#102A43] uppercase">
                <MapPin className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                Site Information
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Site</span>
                <span className="font-semibold text-[#102A43]">{detail.siteName}</span>
              </div>
              {detail.siteAddress && (
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[#52677D]">Address</span>
                  <span className="text-right text-[#102A43]">
                    {detail.siteAddress}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Time Zone</span>
                <span className="telemetry text-[#102A43]">
                  {formatFriendlyTimezone(detail.siteTimezone)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-[#D9E2EC] pt-4 text-sm">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#102A43] uppercase">
                <Clock className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                Approval Dates
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Due date</span>
                <LocalDateTime
                  iso={detail.milestoneDueAt}
                  variant="dateTime"
                  timeZone={detail.siteTimezone}
                  className="telemetry text-[#102A43]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Submitted on</span>
                <LocalDateTime
                  iso={detail.receivedAt}
                  variant="dateTime"
                  className="telemetry text-[#102A43]"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Approved On</span>
                {detail.approvedAt ? (
                  <LocalDateTime
                    iso={detail.approvedAt}
                    variant="dateTime"
                    className="telemetry font-semibold text-[#0F766E]"
                  />
                ) : (
                  <span className="telemetry font-semibold text-[#0F766E]">
                    Approved
                  </span>
                )}
              </div>
            </div>

            {/* Optional details shown only if enabled by the Project Manager */}
            {(detail.locationStatus !== null || detail.duplicateStatus !== null) && (
              <div className="space-y-2.5 border-t border-[#D9E2EC] pt-4 text-sm">
                <p className="text-xs font-semibold tracking-wide text-[#102A43] uppercase">
                  Additional Details
                </p>
                {detail.locationStatus && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#52677D]">Location</span>
                    <LocationStatusPill status={detail.locationStatus} />
                  </div>
                )}
                {detail.distanceFromSiteMeters !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#52677D]">Distance</span>
                    <span className="telemetry text-[#102A43]">
                      {formatClientDistanceCompact(detail.distanceFromSiteMeters)}
                    </span>
                  </div>
                )}
                {detail.duplicateStatus !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#52677D]">Repeat photo</span>
                    <DuplicateStatusPill status={detail.duplicateStatus} />
                  </div>
                )}
              </div>
            )}

            <p className="border-t border-[#D9E2EC] pt-3 text-xs leading-relaxed text-[#52677D]">
              View only. Only work approved by your Project Manager is shown here.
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
