"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Expand,
  History,
  ImageOff,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import { AiEvidencePanel } from "@/components/manager/ai-evidence-panel";
import {
  ManagerActionButton,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import {
  Alert,
  Badge,
  DuplicateStatusPill,
  LocalDateTime,
  LocationStatusPill,
  Modal,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
  Textarea,
} from "@/components/ui";
import {
  getApproveModalAiWarning,
  hasRejectionLikeNoteWording,
} from "@/lib/domain/ai-ui";
import { formatCoordinates } from "@/lib/domain/geofence";
import {
  formatImageFormatLabel,
  formatMilestoneStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";
import type { ManagerSubmissionDetail } from "@/lib/domain/reviews";
import { cn } from "@/lib/utils/cn";

export interface EvidenceInspectorClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  pendingReviewCount: number;
  initialDetail: ManagerSubmissionDetail;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rev-${crypto.randomUUID()}`;
  }
  return `rev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function EvidenceInspectorClient({
  userName,
  userEmail,
  authorizedRoles,
  pendingReviewCount,
  initialDetail,
}: EvidenceInspectorClientProps) {
  const router = useRouter();
  const [detail, setDetail] = React.useState<ManagerSubmissionDetail>(initialDetail);
  const [imageBroken, setImageBroken] = React.useState(false);
  const [refreshingDetail, setRefreshingDetail] = React.useState(false);
  const [zoomOpen, setZoomOpen] = React.useState(false);
  const { succeeded: detailRefreshed, markSuccess: markDetailRefreshed } =
    useTransientSuccess(1800);

  // Decision workflow state
  const [managerNote, setManagerNote] = React.useState("");
  const [approveModalOpen, setApproveModalOpen] = React.useState(false);
  const [rejectModalOpen, setRejectModalOpen] = React.useState(false);
  const [rejectModalReason, setRejectModalReason] = React.useState("");
  const [rejectReasonError, setRejectReasonError] = React.useState<string | null>(
    null
  );
  const [submitting, setSubmitting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "warning" | "danger" | "info";
    title: string;
    message: string;
    showReload?: boolean;
  } | null>(null);

  // Reuse one key per decision payload so retries after dropped connections
  // safely return the already-recorded decision instead of creating duplicates.
  const idempotencyRef = React.useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);

  function getOrCreateIdempotencyKey(
    decision: "approved" | "rejected",
    reason: string
  ): string {
    const fingerprint = `${detail.submissionId}:${decision}:${reason.trim()}`;
    if (
      idempotencyRef.current &&
      idempotencyRef.current.fingerprint === fingerprint
    ) {
      return idempotencyRef.current.key;
    }
    const nextKey = generateIdempotencyKey();
    idempotencyRef.current = { fingerprint, key: nextKey };
    return nextKey;
  }

  const refreshSubmissionDetail = React.useCallback(async () => {
    setRefreshingDetail(true);
    try {
      const res = await fetch(`/api/manager/reviews/${detail.submissionId}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          title: "Couldn't refresh submission",
          message:
            json?.message ?? "Could not load the latest photo and status right now.",
        });
        return;
      }
      setDetail(json.data as ManagerSubmissionDetail);
      setImageBroken(false);
      markDetailRefreshed();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Connection lost",
        message: "Unable to reach the server to refresh this submission.",
      });
    } finally {
      setRefreshingDetail(false);
    }
  }, [detail.submissionId, markDetailRefreshed]);

  function openRejectDialog() {
    setRejectModalReason((prev) =>
      prev.trim() ? prev : managerNote.trim()
    );
    setRejectReasonError(null);
    setRejectModalOpen(true);
  }

  async function submitDecision(
    decision: "approved" | "rejected",
    rawReason: string
  ) {
    if (submitting) return;
    const trimmedReason = rawReason.trim();
    if (decision === "rejected" && trimmedReason.length < 3) {
      setRejectReasonError(
        "Enter a clear reason (at least 3 characters) explaining what the worker needs to retake."
      );
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    setRejectReasonError(null);

    try {
      const idempotencyKey = getOrCreateIdempotencyKey(decision, trimmedReason);
      const res = await fetch(
        `/api/manager/reviews/${detail.submissionId}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            reason: trimmedReason,
            idempotencyKey,
            milestoneId: detail.milestone.id,
          }),
        }
      );

      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.ok) {
        if (res.status === 409) {
          setApproveModalOpen(false);
          setRejectModalOpen(false);
          setFeedback({
            tone: "warning",
            title: "This submission was already updated",
            message:
              json?.message ??
              "Another manager already recorded a decision or a newer photo was submitted. Refresh to see the latest status.",
            showReload: true,
          });
          return;
        }

        if (res.status === 403) {
          setApproveModalOpen(false);
          setRejectModalOpen(false);
          setFeedback({
            tone: "danger",
            title: "Action not allowed",
            message:
              json?.message ??
              "You do not have permission to decide this submission.",
          });
          return;
        }

        const fieldMessage =
          json?.details?.fields?.reason?.[0] ??
          json?.message ??
          "Could not save your decision. Please try again.";
        if (decision === "rejected" && rejectModalOpen) {
          setRejectReasonError(fieldMessage);
        } else {
          setFeedback({
            tone: "danger",
            title: "Couldn't save decision",
            message: fieldMessage,
          });
        }
        return;
      }

      setApproveModalOpen(false);
      setRejectModalOpen(false);
      if (decision === "rejected") {
        setManagerNote(trimmedReason);
      }

      const replayedTag = json.replayed ? " (Already recorded)" : "";
      setFeedback({
        tone: decision === "approved" ? "success" : "warning",
        title:
          decision === "approved"
            ? `Evidence Approved${replayedTag}`
            : `Submission Rejected${replayedTag}`,
        message:
          decision === "approved"
            ? "This milestone is now approved and visible in the Client Portal."
            : `Sent back to ${detail.worker.fullName} to upload a new photo. Your reason is saved in the permanent decision history.`,
      });

      await refreshSubmissionDetail();
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Connection lost",
        message:
          "Your connection dropped while saving this decision. Please try again — your previous action will not be duplicated.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const distanceText =
    detail.telemetry.distanceFromSiteMeters !== null
      ? `${detail.telemetry.distanceFromSiteMeters}m of ${detail.site.radiusMeters}m allowed`
      : "Location not captured";

  const capturedCoordsText =
    detail.telemetry.capturedLatitude !== null &&
    detail.telemetry.capturedLongitude !== null
      ? formatCoordinates(
          detail.telemetry.capturedLatitude,
          detail.telemetry.capturedLongitude
        )
      : "Not captured";

  const siteCoordsText =
    detail.site.latitude !== null && detail.site.longitude !== null
      ? formatCoordinates(detail.site.latitude, detail.site.longitude)
      : "Set on site map";

  return (
    <ManagerShell
      pageTitle="Review Submission"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <Link
          href="/manager/reviews"
          className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-[#102A43]"
        >
          <ArrowLeft
            className="manager-arrow-left h-3.5 w-3.5"
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Review Queue</span>
        </Link>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Top Context Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-surface px-4 py-4 shadow-[var(--shadow-card)] sm:px-5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-accent">
              {detail.project.name}
              {detail.project.code ? ` (${detail.project.code})` : ""} ·{" "}
              {detail.site.name}
            </p>
            <h2 className="mt-0.5 font-headline text-lg font-semibold text-ink">
              {detail.milestone.title}
            </h2>
            <p className="telemetry text-xs text-ink-muted">
              Attempt #{detail.attemptNumber} · #{detail.shortCode} · Sent by{" "}
              {detail.worker.fullName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                Location &amp; Photo Checks
              </span>
              <SystemVerificationPill status={detail.systemVerificationStatus} />
            </div>
            <div className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                Manager Review
              </span>
              <SubmissionReviewStatusPill status={detail.reviewStatus} />
            </div>
            {detail.policy.canDecide && !detail.policy.selfApprovalBlocked && (
              <>
                <div className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-2">
                  <ManagerActionButton
                    size="sm"
                    tone="danger-outline"
                    disabled={submitting}
                    onClick={openRejectDialog}
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Ask for retake
                  </ManagerActionButton>
                  <ManagerActionButton
                    size="sm"
                    tone="teal"
                    shimmer
                    magnetic
                    disabled={submitting}
                    onClick={() => setApproveModalOpen(true)}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Approve
                  </ManagerActionButton>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Primary Split Panel */}
        <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Left: Sticky Photo Viewer & Comparison */}
          <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:col-span-7">
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
              <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-navy/5">
                {detail.signedImageUrl && !imageBroken ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={detail.signedImageUrl}
                      alt={`Submitted photo for ${detail.milestone.title}`}
                      onError={() => setImageBroken(true)}
                      className="max-h-[460px] w-full bg-canvas object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setZoomOpen(true)}
                      aria-label="Open full-size photo"
                      className="manager-btn-glass-dark backdrop-blur-[8px] absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>View Full Size</span>
                    </button>
                  </>
                ) : (
                  <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-subtle text-ink-muted">
                      <ImageOff className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="max-w-sm space-y-1">
                      <p className="text-sm font-semibold text-ink">
                        Photo link expired or unavailable
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {detail.signedUrlError ??
                          "Photos are stored privately for security. Click below to load a fresh viewing link."}
                      </p>
                    </div>
                    <ManagerActionButton
                      size="sm"
                      tone="glass"
                      loading={refreshingDetail}
                      loadingLabel="Refreshing..."
                      succeeded={detailRefreshed}
                      successLabel="Refreshed"
                      onClick={() => void refreshSubmissionDetail()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Refresh Photo
                    </ManagerActionButton>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                <div className="telemetry flex flex-wrap items-center gap-2">
                  <span>
                    {detail.imageWidth} &times; {detail.imageHeight}px
                  </span>
                  <span>&middot;</span>
                  <span>{formatImageFormatLabel(detail.mimeType)}</span>
                  <span>&middot;</span>
                  <span>{formatFileSize(detail.fileSizeBytes)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-ink-muted">
                    Protected photo link
                  </span>
                  <button
                    type="button"
                    disabled={refreshingDetail}
                    onClick={() => void refreshSubmissionDetail()}
                    className="manager-btn-tertiary min-h-[30px] gap-1 px-2 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/80 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={cn(
                        "h-3 w-3",
                        refreshingDetail && "animate-spin"
                      )}
                      aria-hidden="true"
                    />
                    Refresh Link
                  </button>
                </div>
              </div>

              {detail.workerNotes && (
                <div className="rounded-lg border border-slate-200/80 bg-canvas px-3.5 py-2.5">
                  <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Worker Notes
                  </p>
                  <p className="mt-1 text-sm text-ink">{detail.workerNotes}</p>
                </div>
              )}

              {/* Submission Attempt Switcher */}
              {detail.attempts.length > 1 && (
                <div className="space-y-2 border-t border-slate-200/80 pt-3">
                  <p className="text-xs font-semibold text-ink">
                    All Attempts ({detail.attempts.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {detail.attempts.map((att) => {
                      const current = att.submissionId === detail.submissionId;
                      return (
                        <Link
                          key={att.submissionId}
                          href={`/manager/reviews/${att.submissionId}`}
                          className={cn(
                            "manager-chip inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold",
                            current
                              ? "border-[#102A43] bg-[#EBF3FA] text-[#102A43] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ring-1 ring-[#102A43]/15"
                              : "border-slate-200 bg-canvas text-ink-secondary hover:border-slate-300 hover:bg-white hover:text-ink"
                          )}
                        >
                          <span className="telemetry">
                            Attempt #{att.attemptNumber}
                          </span>
                          <SubmissionReviewStatusPill status={att.reviewStatus} />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Matched Reference Comparison Card */}
            {detail.integrity.matchedEvidence && (
              <div className="space-y-3 rounded-xl border border-[var(--status-warning-border)] bg-surface p-4 shadow-[var(--shadow-card)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-headline text-sm font-semibold text-ink">
                      Similar Photo Found Earlier
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      Compare both photos carefully before deciding — similar
                      angles can sometimes trigger this alert.
                    </p>
                  </div>
                  <DuplicateStatusPill
                    status={detail.integrity.duplicateStatus}
                  />
                </div>

                {detail.integrity.matchedEvidence.crossProjectRedacted ? (
                  <Alert tone="info" title="Match Found in Another Project">
                    This photo matched an earlier submission in another project
                    outside your access (
                    {detail.integrity.matchedEvidence.similarityPercent !== null
                      ? `${detail.integrity.matchedEvidence.similarityPercent}% visual match`
                      : "exact duplicate photo"}
                    ). Details and images from that project are hidden for
                    privacy.
                  </Alert>
                ) : (
                  <div className="grid grid-cols-1 items-center gap-3 rounded-lg border border-slate-200/80 bg-canvas p-3 sm:grid-cols-12">
                    <div className="overflow-hidden rounded border border-slate-200 bg-surface sm:col-span-5">
                      {detail.integrity.matchedEvidence.signedImageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={detail.integrity.matchedEvidence.signedImageUrl}
                          alt="Earlier matched submission photo"
                          className="h-36 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center text-xs text-ink-muted">
                          Preview unavailable
                        </div>
                      )}
                    </div>
                    <div className="space-y-1.5 text-xs sm:col-span-7">
                      <p className="font-semibold text-ink">
                        {detail.integrity.matchedEvidence.milestoneTitle ??
                          "Earlier Submission"}
                      </p>
                      <p className="text-ink-secondary">
                        {detail.integrity.matchedEvidence.projectName} ·{" "}
                        {detail.integrity.matchedEvidence.siteName}
                      </p>
                      <p className="text-ink-muted">
                        Worker: {detail.integrity.matchedEvidence.workerName}
                      </p>
                      {detail.integrity.matchedEvidence.receivedAt && (
                        <p className="telemetry text-ink-muted">
                          <LocalDateTime
                            iso={detail.integrity.matchedEvidence.receivedAt}
                            variant="dateTime"
                            prefix="Received: "
                          />
                        </p>
                      )}
                      {detail.integrity.matchedEvidence.matchedSubmissionId && (
                        <Link
                          href={`/manager/reviews/${detail.integrity.matchedEvidence.matchedSubmissionId}`}
                          className="-mx-1.5 manager-btn-tertiary mt-1 min-h-[32px] gap-1 px-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70"
                        >
                          <span>Open Matched Submission</span>
                          <ArrowRight
                            className="manager-arrow-right h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Photo & Location Details */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            <div className="space-y-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)]">
              <div>
                <h3 className="font-headline text-base font-semibold text-ink">
                  Photo &amp; Location Details
                </h3>
                <p className="text-xs text-ink-secondary">
                  Automatic checks verify where the photo was taken and whether
                  it was used before.
                </p>
              </div>

              <Alert
                tone={
                  detail.integrity.duplicateNotice.tone === "verified"
                    ? "success"
                    : detail.integrity.duplicateNotice.tone === "warning"
                    ? "warning"
                    : "danger"
                }
                title={detail.integrity.duplicateNotice.headline}
              >
                {detail.integrity.duplicateNotice.body}
              </Alert>

              {/* Site Location */}
              <div className="space-y-2.5 border-t border-slate-200/80 pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Site Location
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Location Status</span>
                  <LocationStatusPill status={detail.telemetry.locationStatus} />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Photo Location</span>
                  <span className="telemetry text-right font-medium text-ink">
                    {capturedCoordsText}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Site Location</span>
                  <span className="telemetry text-right font-medium text-ink">
                    {siteCoordsText}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Distance from Site</span>
                  <span className="telemetry text-right font-semibold text-ink">
                    {distanceText}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">GPS Accuracy</span>
                  <span className="telemetry text-right text-ink">
                    {detail.telemetry.gpsAccuracyMeters !== null
                      ? `±${detail.telemetry.gpsAccuracyMeters}m`
                      : "Not reported"}
                  </span>
                </div>
              </div>

              {/* Timestamps */}
              <div className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Dates &amp; Times
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Photo Taken</span>
                  {detail.telemetry.capturedAt ? (
                    <LocalDateTime
                      iso={detail.telemetry.capturedAt}
                      variant="dateTime"
                      className="telemetry text-right text-ink"
                    />
                  ) : (
                    <span className="telemetry text-right text-ink">
                      Not provided
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Received</span>
                  <LocalDateTime
                    iso={detail.telemetry.receivedAt}
                    variant="dateTime"
                    className="telemetry text-right font-semibold text-ink"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Milestone Due</span>
                  <span className="telemetry text-right text-ink">
                    <LocalDateTime
                      iso={detail.milestone.dueAt}
                      variant="dateTime"
                      timeZone={detail.site.timezone}
                    />{" "}
                    ({detail.site.timezone})
                  </span>
                </div>
              </div>

              {/* Photo Reuse Check */}
              <div className="space-y-2 border-t border-slate-200/80 pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-accent"
                    aria-hidden="true"
                  />
                  Photo Reuse Check
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Result</span>
                  <DuplicateStatusPill
                    status={detail.integrity.duplicateStatus}
                  />
                </div>

                {detail.integrity.duplicateSimilarityPercent !== null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Visual Match</span>
                    <span className="telemetry text-right font-semibold text-ink">
                      {detail.integrity.duplicateSimilarityPercent}% visual match
                    </span>
                  </div>
                )}

                <details className="rounded-lg border border-slate-200/80 bg-canvas px-3 py-2">
                  <summary className="cursor-pointer font-medium text-ink-secondary hover:text-ink">
                    Technical Reference Details
                  </summary>
                  <div className="mt-2 space-y-1.5 border-t border-slate-200/80 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-secondary">File Fingerprint</span>
                      <span
                        title={detail.integrity.sha256}
                        className="telemetry text-right text-ink"
                      >
                        {detail.integrity.sha256.slice(0, 18)}&hellip;
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-secondary">
                        Visual Signature ({detail.integrity.phashVersion})
                      </span>
                      <span className="telemetry text-right text-ink">
                        {detail.integrity.phashHex ?? "Not computed"}
                      </span>
                    </div>
                    {detail.integrity.duplicateHammingDistance !== null && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ink-secondary">Difference Score</span>
                        <span className="telemetry text-right text-ink">
                          {detail.integrity.duplicateHammingDistance} bits
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-secondary">Policy Scope</span>
                      <span className="telemetry text-right text-ink-muted">
                        {detail.integrity.duplicateCheckScope === "global"
                          ? "All projects"
                          : "This project"}{" "}
                        ·{" "}
                        {detail.integrity.configuredPhashThreshold !== null
                          ? `≤ ${detail.integrity.configuredPhashThreshold}`
                          : "default"}
                      </span>
                    </div>
                  </div>
                </details>
              </div>

              {/* Submitting Worker */}
              <div className="space-y-1.5 border-t border-slate-200/80 pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <UserCheck
                    className="h-3.5 w-3.5 text-accent"
                    aria-hidden="true"
                  />
                  Submitted By
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Name</span>
                  <span className="font-medium text-ink">
                    {detail.worker.fullName}
                  </span>
                </div>
                {detail.worker.email && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-secondary">Email</span>
                    <span className="telemetry text-ink-muted">
                      {detail.worker.email}
                    </span>
                  </div>
                )}
              </div>

              <p className="border-t border-border pt-3 text-xs leading-relaxed text-ink-muted">
                Location and photo checks help verify where and when a photo was
                taken, not work quality. Final approval always requires your
                review.
              </p>
            </div>

            {Boolean(detail.aiEvidence?.enabled && detail.aiEvidence?.configured) && (
              <AiEvidencePanel
                submissionId={detail.submissionId}
                initialSummary={detail.aiEvidence}
                onSummaryChange={(nextAi) =>
                  setDetail((prev) => ({ ...prev, aiEvidence: nextAi }))
                }
              />
            )}
          </div>
        </section>

        {/* Bottom Decision Card + Decision History */}
        <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div
            id="decision-controls"
            className="scroll-mt-24 space-y-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-headline text-base font-semibold text-ink">
                  Your Decision
                </h3>
                <p className="text-xs text-ink-secondary">
                  Once saved, your decision is locked so reviews cannot overwrite
                  each other.
                </p>
              </div>
              <SubmissionReviewStatusPill status={detail.reviewStatus} />
            </div>

            {feedback && (
              <Alert tone={feedback.tone} title={feedback.title}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{feedback.message}</span>
                  {feedback.showReload && (
                    <ManagerActionButton
                      size="sm"
                      tone="glass"
                      loading={refreshingDetail}
                      loadingLabel="Refreshing..."
                      onClick={() => void refreshSubmissionDetail()}
                    >
                      Refresh Status
                    </ManagerActionButton>
                  )}
                </div>
              </Alert>
            )}

            {detail.policy.selfApprovalBlocked ? (
              <Alert
                tone="warning"
                title="Another Manager Must Review This Photo"
              >
                {detail.policy.decisionDisabledReason}
              </Alert>
            ) : !detail.policy.canDecide ? (
              <div className="space-y-2 rounded-lg border border-slate-200/80 bg-canvas p-4 text-sm">
                <p className="font-semibold text-ink">
                  {detail.policy.decisionDisabledReason}
                </p>
                {detail.milestone.reviewedAt && (
                  <p className="text-xs text-ink-secondary">
                    Recorded by{" "}
                    <span className="font-semibold text-ink">
                      {detail.milestone.reviewedByName ?? "Project Manager"}
                    </span>{" "}
                    on{" "}
                    <LocalDateTime
                      iso={detail.milestone.reviewedAt}
                      variant="dateTime"
                      className="telemetry"
                    />
                    .
                  </p>
                )}
                {detail.milestone.reviewNotes && (
                  <div className="rounded border border-slate-200 bg-surface px-3 py-2 text-xs">
                    <span className="font-semibold text-ink-secondary">
                      Notes:{" "}
                    </span>
                    <span className="text-ink">
                      {detail.milestone.reviewNotes}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-ink-secondary">
                    Quick retake reasons
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(["Blurry", "Too dark", "Wrong item", "Too far"] as const).map(
                      (reason) => (
                        <button
                          key={reason}
                          type="button"
                          onClick={() =>
                            setManagerNote((prev) => {
                              const clean = prev.trim();
                              if (!clean) return `${reason} — please retake.`;
                              if (clean.toLowerCase().includes(reason.toLowerCase())) {
                                return prev;
                              }
                              return `${clean} ${reason} — please retake.`;
                            })
                          }
                          className="manager-chip min-h-[34px] rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#102A43] hover:border-[#102A43] hover:bg-white cursor-pointer"
                        >
                          + {reason}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <Textarea
                  label="Review Note or Rejection Reason"
                  rows={3}
                  value={managerNote}
                  onChange={(e) => setManagerNote(e.target.value)}
                  placeholder="Optional when approving. Required when asking for a retake."
                  hint="Saved permanently in the decision history."
                />

                <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                  <ManagerActionButton
                    tone="danger"
                    disabled={submitting}
                    onClick={openRejectDialog}
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Ask for retake
                  </ManagerActionButton>
                  <ManagerActionButton
                    tone="teal"
                    shimmer
                    magnetic
                    disabled={submitting}
                    onClick={() => setApproveModalOpen(true)}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Approve
                  </ManagerActionButton>
                </div>
              </>
            )}
          </div>

          {/* Decision History Timeline */}
          <div className="space-y-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-headline text-base font-semibold text-ink">
                <History className="h-4 w-4 text-accent" aria-hidden="true" />
                Decision History
              </h3>
              <span className="telemetry text-xs text-ink-muted">
                {pluralize(detail.auditHistory.length, "update")}
              </span>
            </div>

            {detail.auditHistory.length === 0 ? (
              <p className="text-xs text-ink-secondary">
                No updates recorded for this milestone yet.
              </p>
            ) : (
              <ol className="space-y-3">
                {detail.auditHistory.map((entry) => {
                  const tone =
                    entry.newStatus === "approved"
                      ? "verified"
                      : entry.newStatus === "rejected"
                      ? "danger"
                      : entry.newStatus === "submitted"
                      ? "warning"
                      : "neutral";

                  return (
                    <li
                      key={entry.id}
                      className={cn(
                        "space-y-1.5 rounded-lg border border-border border-l-[3px] bg-canvas p-3",
                        entry.newStatus === "approved"
                          ? "border-l-[#0F766E]"
                          : entry.newStatus === "rejected"
                          ? "border-l-[#B42318]"
                          : entry.newStatus === "submitted"
                          ? "border-l-[#F4B740]"
                          : "border-l-[#BCCCDC]"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={tone}>
                            {formatMilestoneStatusLabel(entry.newStatus)}
                          </Badge>
                          <span className="text-xs font-semibold text-ink">
                            {entry.actorName}
                          </span>
                        </div>
                        <LocalDateTime
                          iso={entry.createdAt}
                          variant="dateTime"
                          className="telemetry text-xs text-ink-muted"
                        />
                      </div>

                      <p className="text-xs text-ink-secondary">
                        {entry.oldStatus
                          ? `Changed from ${formatMilestoneStatusLabel(entry.oldStatus)} to ${formatMilestoneStatusLabel(entry.newStatus)}`
                          : `Started as ${formatMilestoneStatusLabel(entry.newStatus)}`}
                        {typeof entry.metadata.attempt_number === "number"
                          ? ` · Attempt #${entry.metadata.attempt_number}`
                          : ""}
                      </p>

                      {entry.reason && (
                        <p className="rounded border border-slate-200 bg-surface px-2.5 py-1.5 text-xs text-ink">
                          <span className="font-semibold text-ink-secondary">
                            Reason:{" "}
                          </span>
                          {entry.reason}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>
      </div>

      {/* Confirmation Modal: Approve Evidence */}
      <Modal
        open={approveModalOpen}
        onClose={() => !submitting && setApproveModalOpen(false)}
        title="Approve This Submission?"
        description={`${detail.milestone.title} · #${detail.shortCode}`}
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={submitting}
              onClick={() => setApproveModalOpen(false)}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              tone="teal"
              shimmer
              loading={submitting}
              loadingLabel="Approving..."
              onClick={() => void submitDecision("approved", managerNote)}
            >
              Approve Photo
            </ManagerActionButton>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-secondary">
          <p>
            Approving marks{" "}
            <strong className="text-ink">{detail.milestone.title}</strong> as{" "}
            <strong className="text-verified">Approved</strong>, stops new
            submissions, and makes this photo visible in the Client Portal.
          </p>

          {detail.systemVerificationStatus !== "passed" && (
            <Alert
              tone={
                detail.systemVerificationStatus === "failed"
                  ? "danger"
                  : "warning"
              }
              title="One or More Checks Need Your Attention"
            >
              <div className="flex items-start gap-2">
                {detail.systemVerificationStatus === "failed" ? (
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>
                  Automatic checks flagged{" "}
                  <strong>
                    {detail.systemVerificationStatus === "failed"
                      ? "an issue"
                      : detail.systemVerificationStatus === "needs_review"
                      ? "something to double-check"
                      : detail.systemVerificationStatus === "pending"
                      ? "checks still running"
                      : "passed"}
                  </strong>{" "}
                  (Location:{" "}
                  {detail.telemetry.locationStatus === "inside"
                    ? "At site"
                    : detail.telemetry.locationStatus === "borderline"
                    ? "Near site edge"
                    : detail.telemetry.locationStatus === "outside"
                    ? "Away from site"
                    : detail.telemetry.locationStatus === "poor_accuracy"
                    ? "Weak location signal"
                    : detail.telemetry.locationStatus === "unavailable"
                    ? "Location not captured"
                    : "Location needs checking"}
                  , Photo:{" "}
                  {detail.integrity.duplicateStatus === "exact_match"
                    ? "Same photo used before"
                    : detail.integrity.duplicateStatus === "similar_match"
                    ? "Looks like an earlier photo"
                    : "No repeat found"}
                  ). Please confirm you reviewed this photo before approving.
                </span>
              </div>
            </Alert>
          )}

          {(() => {
            const aiWarning = getApproveModalAiWarning(detail.aiEvidence);
            return aiWarning ? (
              <Alert tone={aiWarning.tone} title={aiWarning.title}>
                {aiWarning.message}
              </Alert>
            ) : null;
          })()}

          {hasRejectionLikeNoteWording(managerNote) && (
            <Alert
              tone="warning"
              title="Note Sounds Like a Retake or Rejection Request"
            >
              Your note mentions a retake, rejection, or photo issue. Double-check
              whether you meant to click <strong>Reject Photo</strong> instead of
              approving this milestone.
            </Alert>
          )}

          {managerNote.trim() && (
            <div className="rounded-lg border border-slate-200 bg-canvas p-3 text-xs">
              <span className="font-semibold text-ink">Note: </span>
              <span className="text-ink-secondary">{managerNote.trim()}</span>
            </div>
          )}
        </div>
      </Modal>

      {/* Confirmation Modal: Reject Submission */}
      <Modal
        open={rejectModalOpen}
        onClose={() => !submitting && setRejectModalOpen(false)}
        title="Reject This Submission?"
        description={`${detail.milestone.title} · ${detail.worker.fullName}`}
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={submitting}
              onClick={() => setRejectModalOpen(false)}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              tone="danger"
              loading={submitting}
              loadingLabel="Submitting..."
              onClick={() =>
                void submitDecision("rejected", rejectModalReason)
              }
            >
              Reject &amp; Request Retake
            </ManagerActionButton>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-secondary">
            This asks{" "}
            <strong className="text-ink">{detail.worker.fullName}</strong> to
            upload a new photo while keeping this attempt and your reason saved
            permanently.
          </p>

          <Textarea
            label="Reason for Rejection (Visible to Worker)"
            required
            rows={4}
            value={rejectModalReason}
            onChange={(e) => {
              setRejectModalReason(e.target.value);
              if (rejectReasonError) setRejectReasonError(null);
            }}
            error={rejectReasonError ?? undefined}
            hint="Shared with the assigned Worker so they know what to fix. Never shown in the Client Portal."
            placeholder="Explain clearly what needs to be fixed or photographed again..."
          />
        </div>
      </Modal>

      {/* Full-Size Photo Lightbox */}
      <Modal
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title={`Full Photo — #${detail.shortCode}`}
        description={`${detail.milestone.title} · ${detail.imageWidth} × ${detail.imageHeight}px`}
        maxWidthClass="max-w-4xl"
      >
        {detail.signedImageUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={detail.signedImageUrl}
            alt={`Full-size submitted photo for ${detail.milestone.title}`}
            className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
          />
        ) : (
          <p className="text-sm text-ink-secondary">Photo unavailable.</p>
        )}
      </Modal>
    </ManagerShell>
  );
}
