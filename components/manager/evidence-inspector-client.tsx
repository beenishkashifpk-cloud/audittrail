"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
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
import {
  Alert,
  Badge,
  Button,
  DuplicateStatusPill,
  LocationStatusPill,
  Modal,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
  Textarea,
} from "@/components/ui";
import { formatCoordinates } from "@/lib/domain/geofence";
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

  // Maintain one deterministic idempotency key per (decision, reason) payload so
  // retrying after a dropped response safely replays instead of triggering 409 conflict.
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
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          title: "Refresh failed",
          message:
            json?.message ?? "Could not reload the latest evidence state.",
        });
        return;
      }
      setDetail(json.data as ManagerSubmissionDetail);
      setImageBroken(false);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network error",
        message: "Unable to reach the server to refresh evidence details.",
      });
    } finally {
      setRefreshingDetail(false);
    }
  }, [detail.submissionId]);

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
    const trimmedReason = rawReason.trim();
    if (decision === "rejected" && trimmedReason.length < 3) {
      setRejectReasonError(
        "Enter a clear rejection reason (at least 3 characters) explaining what the worker must recapture."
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

      const json = await res.json();

      if (!res.ok || !json?.ok) {
        if (res.status === 409) {
          setApproveModalOpen(false);
          setRejectModalOpen(false);
          setFeedback({
            tone: "warning",
            title: "Concurrent Decision Conflict (HTTP 409)",
            message:
              json?.message ??
              "This submission was already decided by another manager or replaced by a newer submission. Reload to inspect the latest status.",
            showReload: true,
          });
          return;
        }

        if (res.status === 403) {
          setApproveModalOpen(false);
          setRejectModalOpen(false);
          setFeedback({
            tone: "danger",
            title: "Decision Blocked by Authorization Policy",
            message:
              json?.message ??
              "You are not permitted to record a decision on this submission.",
          });
          return;
        }

        const fieldMessage =
          json?.details?.fields?.reason?.[0] ??
          json?.message ??
          "Could not record manager decision.";
        if (decision === "rejected" && rejectModalOpen) {
          setRejectReasonError(fieldMessage);
        } else {
          setFeedback({
            tone: "danger",
            title: "Decision Failed",
            message: fieldMessage,
          });
        }
        return;
      }

      // Close confirmation modals & persist UI note
      setApproveModalOpen(false);
      setRejectModalOpen(false);
      if (decision === "rejected") {
        setManagerNote(trimmedReason);
      }

      const replayedTag = json.replayed
        ? " (Safe idempotent replay — already recorded)"
        : "";
      setFeedback({
        tone: decision === "approved" ? "success" : "warning",
        title:
          decision === "approved"
            ? `Evidence Approved${replayedTag}`
            : `Submission Rejected${replayedTag}`,
        message:
          decision === "approved"
            ? "Milestone marked Approved and locked. Approved evidence is now eligible for the authorized Client Portal."
            : `Submission rejected and returned to ${detail.worker.fullName} for resubmission. Reason preserved in immutable audit history.`,
      });

      await refreshSubmissionDetail();
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Interrupted",
        message:
          "Connection dropped while submitting your decision. You can safely retry — the same idempotency key will prevent duplicate transitions.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const distanceText =
    detail.telemetry.distanceFromSiteMeters !== null
      ? `${detail.telemetry.distanceFromSiteMeters}m / ${detail.site.radiusMeters}m configured`
      : "Unavailable (GPS not captured)";

  const capturedCoordsText =
    detail.telemetry.capturedLatitude !== null &&
    detail.telemetry.capturedLongitude !== null
      ? formatCoordinates(
          detail.telemetry.capturedLatitude,
          detail.telemetry.capturedLongitude
        )
      : "Unavailable";

  const siteCoordsText =
    detail.site.latitude !== null && detail.site.longitude !== null
      ? formatCoordinates(detail.site.latitude, detail.site.longitude)
      : "Configured on site map";

  return (
    <ManagerShell
      pageTitle={`Submission #${detail.shortCode}`}
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <div className="flex items-center gap-2">
          <Link
            href="/manager/reviews"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink hover:bg-subtle"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Review Queue</span>
          </Link>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Top Context Strip: Clear Separation of System Verification vs Manager Review */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 shadow-[var(--shadow-card)]">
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
              Submission #{detail.shortCode} · Attempt #{detail.attemptNumber} ·
              Submitted by {detail.worker.fullName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-col items-start sm:items-end gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                Automated Checks
              </span>
              <SystemVerificationPill status={detail.systemVerificationStatus} />
            </div>
            <div className="hidden sm:block h-8 w-px bg-border" aria-hidden="true" />
            <div className="flex flex-col items-start sm:items-end gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                Manager Review
              </span>
              <SubmissionReviewStatusPill status={detail.reviewStatus} />
            </div>
          </div>
        </section>

        {/* Primary Split Panel: Left Private Signed Photo Viewer + Right Telemetry & Metadata */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left: Evidence Image Viewer & Matched Reference Comparison */}
          <div className="flex flex-col gap-4 lg:col-span-7">
            <div className="rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
              <div className="relative overflow-hidden rounded-lg border border-border bg-navy/5">
                {detail.signedImageUrl && !imageBroken ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={detail.signedImageUrl}
                      alt={`Submitted evidence for ${detail.milestone.title}`}
                      onError={() => setImageBroken(true)}
                      className="max-h-[460px] w-full object-contain bg-canvas"
                    />
                    <button
                      type="button"
                      onClick={() => setZoomOpen(true)}
                      aria-label="Inspect full-resolution photo"
                      className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-navy/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy cursor-pointer"
                    >
                      <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Inspect Full Size</span>
                    </button>
                  </>
                ) : (
                  <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-subtle text-ink-muted">
                      <ImageOff className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="max-w-sm space-y-1">
                      <p className="text-sm font-semibold text-ink">
                        Photo Link Expired or Unavailable
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {detail.signedUrlError ??
                          "Evidence photos are stored privately for security. Click below to load a fresh viewing link."}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={refreshingDetail}
                      onClick={() => void refreshSubmissionDetail()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Refresh Photo Link
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                <div className="flex flex-wrap items-center gap-2 telemetry">
                  <span>
                    {detail.imageWidth} &times; {detail.imageHeight}px
                  </span>
                  <span>&middot;</span>
                  <span>{detail.mimeType}</span>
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
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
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
                <div className="rounded-lg border border-border bg-canvas px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    Field Worker Notes
                  </p>
                  <p className="mt-1 text-sm text-ink">{detail.workerNotes}</p>
                </div>
              )}

              {/* Submission Attempt Switcher (when resubmissions exist) */}
              {detail.attempts.length > 1 && (
                <div className="border-t border-border pt-3 space-y-2">
                  <p className="text-xs font-semibold text-ink">
                    Milestone Submission Attempts ({detail.attempts.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {detail.attempts.map((att) => {
                      const current = att.submissionId === detail.submissionId;
                      return (
                        <Link
                          key={att.submissionId}
                          href={`/manager/reviews/${att.submissionId}`}
                          className={cn(
                            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                            current
                              ? "border-accent bg-[var(--status-info-bg)] text-accent"
                              : "border-border bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink"
                          )}
                        >
                          <span className="telemetry">
                            Attempt #{att.attemptNumber}
                          </span>
                          <Badge
                            tone={
                              att.reviewStatus === "approved"
                                ? "verified"
                                : att.reviewStatus === "rejected"
                                ? "danger"
                                : att.reviewStatus === "pending_review"
                                ? "warning"
                                : "neutral"
                            }
                          >
                            {att.reviewStatus.replace("_", " ")}
                          </Badge>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Matched Reference Comparison Card (only shown when duplicate/similar flagged) */}
            {detail.integrity.matchedEvidence && (
              <div className="rounded-xl border border-[var(--status-warning-border)] bg-surface p-4 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-headline text-sm font-semibold text-ink">
                      Matched Earlier Evidence Comparison
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      Compare side-by-side before deciding — visual similarity
                      alone is not proof of fraud.
                    </p>
                  </div>
                  <DuplicateStatusPill
                    status={detail.integrity.duplicateStatus}
                  />
                </div>

                {detail.integrity.matchedEvidence.crossProjectRedacted ? (
                  <Alert tone="info" title="Cross-Project Privacy Redaction">
                    This image matched an earlier submission in another project
                    outside your authorized manager scope (
                    {detail.integrity.matchedEvidence.similarityPercent !== null
                      ? `${detail.integrity.matchedEvidence.similarityPercent}% visual match`
                      : "exact duplicate photo"}
                    ). Cross-project images and project details are intentionally
                    withheld.
                  </Alert>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-center rounded-lg border border-border bg-canvas p-3">
                    <div className="sm:col-span-5 overflow-hidden rounded border border-border bg-surface">
                      {detail.integrity.matchedEvidence.signedImageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={detail.integrity.matchedEvidence.signedImageUrl}
                          alt="Earlier matched evidence reference"
                          className="h-36 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center text-xs text-ink-muted">
                          Preview unavailable
                        </div>
                      )}
                    </div>
                    <div className="sm:col-span-7 space-y-1.5 text-xs">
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
                          Received:{" "}
                          <span suppressHydrationWarning>
                            {new Date(
                              detail.integrity.matchedEvidence.receivedAt
                            ).toLocaleString()}
                          </span>
                        </p>
                      )}
                      {detail.integrity.matchedEvidence.matchedSubmissionId && (
                        <Link
                          href={`/manager/reviews/${detail.integrity.matchedEvidence.matchedSubmissionId}`}
                          className="inline-block pt-1 font-semibold text-accent hover:underline"
                        >
                          Inspect Matched Submission &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Telemetry, Integrity & Policy Metadata */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4">
              <div>
                <h3 className="font-headline text-base font-semibold text-ink">
                  Automated Check Details
                </h3>
                <p className="text-xs text-ink-secondary">
                  Location boundary distance and photo reuse checks computed on
                  the server.
                </p>
              </div>

              {/* Duplicate / Visual Similarity Notice (strictly non-accusatory!) */}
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

              {/* Location & Boundary Checks */}
              <div className="space-y-2.5 border-t border-border pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Site Location Checks
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Boundary Status</span>
                  <LocationStatusPill status={detail.telemetry.locationStatus} />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Submitted Location</span>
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
                  <span className="text-ink-secondary">
                    Distance vs. Site Radius
                  </span>
                  <span className="telemetry text-right font-semibold text-ink">
                    {distanceText}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Location Accuracy</span>
                  <span className="telemetry text-right text-ink">
                    {detail.telemetry.gpsAccuracyMeters !== null
                      ? `±${detail.telemetry.gpsAccuracyMeters}m`
                      : "Not reported"}
                  </span>
                </div>
              </div>

              {/* Timestamps */}
              <div className="space-y-2 border-t border-border pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Evidence Timestamps
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">
                    Capture Time (Device)
                  </span>
                  <span
                    suppressHydrationWarning
                    className="telemetry text-right text-ink"
                  >
                    {detail.telemetry.capturedAt
                      ? new Date(detail.telemetry.capturedAt).toLocaleString()
                      : "Not provided"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">
                    Server Receipt (Confirmed)
                  </span>
                  <span
                    suppressHydrationWarning
                    className="telemetry text-right font-semibold text-ink"
                  >
                    {new Date(detail.telemetry.receivedAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Milestone Due</span>
                  <span className="telemetry text-right text-ink">
                    <span suppressHydrationWarning>
                      {new Date(detail.milestone.dueAt).toLocaleString()}
                    </span>{" "}
                    ({detail.site.timezone})
                  </span>
                </div>
              </div>

              {/* Duplicate & Similarity Check */}
              <div className="space-y-2 border-t border-border pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-accent"
                    aria-hidden="true"
                  />
                  Duplicate &amp; Similar Photo Check
                </p>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">Check Result</span>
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

                <details className="rounded-lg border border-border bg-canvas px-3 py-2">
                  <summary className="cursor-pointer font-medium text-ink-secondary hover:text-ink">
                    Technical Reference Details
                  </summary>
                  <div className="mt-2 space-y-1.5 border-t border-border pt-2">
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
                        {detail.integrity.duplicateCheckScope} ·{" "}
                        {detail.integrity.configuredPhashThreshold !== null
                          ? `≤ ${detail.integrity.configuredPhashThreshold}`
                          : "threshold unconfirmed"}
                      </span>
                    </div>
                  </div>
                </details>
              </div>

              {/* Worker Metadata */}
              <div className="space-y-1.5 border-t border-border pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <UserCheck
                    className="h-3.5 w-3.5 text-accent"
                    aria-hidden="true"
                  />
                  Submitting Worker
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

              <p className="border-t border-border pt-3 text-[11px] leading-relaxed text-ink-muted">
                Note: GPS and hash telemetry confirm device location and file
                uniqueness, not visual workmanship quality. Final approval
                always requires human Manager judgment.
              </p>
            </div>
          </div>
        </section>

        {/* Bottom Decision Bar + Immutable Audit History */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Manager Decision Card */}
          <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-headline text-base font-semibold text-ink">
                  Manager Decision
                </h3>
                <p className="text-xs text-ink-secondary">
                  Decisions are locked once recorded so conflicting reviews
                  cannot overwrite each other.
                </p>
              </div>
              <SubmissionReviewStatusPill status={detail.reviewStatus} />
            </div>

            {feedback && (
              <Alert tone={feedback.tone} title={feedback.title}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{feedback.message}</span>
                  {feedback.showReload && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={refreshingDetail}
                      onClick={() => void refreshSubmissionDetail()}
                    >
                      Reload Latest Status
                    </Button>
                  )}
                </div>
              </Alert>
            )}

            {detail.policy.selfApprovalBlocked ? (
              <Alert
                tone="warning"
                title="Self-Approval Blocked by Project Policy"
              >
                {detail.policy.decisionDisabledReason}
              </Alert>
            ) : !detail.policy.canDecide ? (
              <div className="rounded-lg border border-border bg-canvas p-4 space-y-2 text-sm">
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
                    <span suppressHydrationWarning className="telemetry">
                      {new Date(detail.milestone.reviewedAt).toLocaleString()}
                    </span>
                    .
                  </p>
                )}
                {detail.milestone.reviewNotes && (
                  <div className="rounded border border-border bg-surface px-3 py-2 text-xs">
                    <span className="font-semibold text-ink-secondary">
                      Recorded Notes / Reason:{" "}
                    </span>
                    <span className="text-ink">
                      {detail.milestone.reviewNotes}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Textarea
                  label="Manager Notes / Rejection Reason"
                  rows={3}
                  value={managerNote}
                  onChange={(e) => setManagerNote(e.target.value)}
                  placeholder="Optional for approvals; required when rejecting (e.g., 'Photo too blurry — recapture mounting bolts clearly in frame')."
                  hint="Your note is permanently logged in the milestone audit history."
                />

                <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                  <Button
                    type="button"
                    variant="danger"
                    disabled={submitting}
                    onClick={openRejectDialog}
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Reject Submission
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={submitting}
                    onClick={() => setApproveModalOpen(true)}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Approve Evidence
                  </Button>
                </div>
              </>
            )}
          </div>

          {/* Immutable Audit History Timeline */}
          <div className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-headline text-base font-semibold text-ink">
                <History className="h-4 w-4 text-accent" aria-hidden="true" />
                Audit History
              </h3>
              <span className="telemetry text-xs text-ink-muted">
                {detail.auditHistory.length} event(s)
              </span>
            </div>

            {detail.auditHistory.length === 0 ? (
              <p className="text-xs text-ink-secondary">
                No audit events recorded for this milestone yet.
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
                      className="rounded-lg border border-border bg-canvas p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge tone={tone}>{entry.newStatus}</Badge>
                          <span className="text-xs font-semibold text-ink">
                            {entry.actorName}
                          </span>
                        </div>
                        <span
                          suppressHydrationWarning
                          className="telemetry text-[11px] text-ink-muted"
                        >
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <p className="text-xs text-ink-secondary">
                        {entry.oldStatus
                          ? `Transitioned from "${entry.oldStatus}" to "${entry.newStatus}"`
                          : `Initialized as "${entry.newStatus}"`}
                        {typeof entry.metadata.attempt_number === "number"
                          ? ` · Attempt #${entry.metadata.attempt_number}`
                          : ""}
                      </p>

                      {entry.reason && (
                        <p className="rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-ink">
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
        title="Confirm Evidence Approval"
        description={`Submission #${detail.shortCode} · ${detail.milestone.title}`}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setApproveModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={() => void submitDecision("approved", managerNote)}
            >
              Confirm Approval
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-secondary">
          <p>
            Approving this submission marks{" "}
            <strong className="text-ink">{detail.milestone.title}</strong> as{" "}
            <strong className="text-verified">Approved</strong> and locks the
            milestone against further worker submissions.
          </p>

          {detail.systemVerificationStatus !== "passed" && (
            <Alert
              tone={
                detail.systemVerificationStatus === "failed"
                  ? "danger"
                  : "warning"
              }
              title="Automated Verification Did Not Pass Cleanly"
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
                      ? "a verification issue"
                      : detail.systemVerificationStatus === "needs_review"
                      ? "items needing manual review"
                      : detail.systemVerificationStatus === "pending"
                      ? "checks still pending"
                      : "passed"}
                  </strong>{" "}
                  (GPS:{" "}
                  {detail.telemetry.locationStatus === "inside"
                    ? "Inside site area"
                    : detail.telemetry.locationStatus === "borderline"
                    ? "Near site boundary"
                    : detail.telemetry.locationStatus === "outside"
                    ? "Outside site area"
                    : detail.telemetry.locationStatus === "poor_accuracy"
                    ? "Weak GPS signal"
                    : detail.telemetry.locationStatus === "unavailable"
                    ? "GPS unavailable"
                    : "Manual GPS review needed"}
                  , photo check:{" "}
                  {detail.integrity.duplicateStatus === "exact_match"
                    ? "Exact duplicate match"
                    : detail.integrity.duplicateStatus === "similar_match"
                    ? "Similar photo match"
                    : "No duplicate detected"}
                  ). Confirm that you have manually checked this photo before
                  approving.
                </span>
              </div>
            </Alert>
          )}

          {managerNote.trim() && (
            <div className="rounded-lg border border-border bg-canvas p-3 text-xs">
              <span className="font-semibold text-ink">Approval note: </span>
              <span className="text-ink-secondary">{managerNote.trim()}</span>
            </div>
          )}
        </div>
      </Modal>

      {/* Confirmation Modal: Reject Submission (Mandatory Reason) */}
      <Modal
        open={rejectModalOpen}
        onClose={() => !submitting && setRejectModalOpen(false)}
        title="Confirm Evidence Rejection"
        description={`Submission #${detail.shortCode} · ${detail.milestone.title} (${detail.worker.fullName})`}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setRejectModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={submitting}
              onClick={() =>
                void submitDecision("rejected", rejectModalReason)
              }
            >
              Confirm Rejection
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-secondary">
            Rejecting returns the milestone to{" "}
            <strong className="text-ink">{detail.worker.fullName}</strong> for
            resubmission while permanently preserving this attempt and your
            rejection reason in the audit trail.
          </p>

          <Textarea
            label="Required Rejection Reason"
            required
            rows={4}
            value={rejectModalReason}
            onChange={(e) => {
              setRejectModalReason(e.target.value);
              if (rejectReasonError) setRejectReasonError(null);
            }}
            error={rejectReasonError ?? undefined}
            placeholder="Explain clearly why this photo is rejected and what the worker must capture when resubmitting..."
          />
        </div>
      </Modal>

      {/* Full-Size Evidence Photo Lightbox */}
      <Modal
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title={`Full Evidence Preview — #${detail.shortCode}`}
        description={`${detail.milestone.title} · ${detail.imageWidth} × ${detail.imageHeight}px`}
        maxWidthClass="max-w-4xl"
      >
        {detail.signedImageUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={detail.signedImageUrl}
            alt={`Full-resolution evidence for ${detail.milestone.title}`}
            className="mx-auto max-h-[70vh] w-auto rounded-lg object-contain"
          />
        ) : (
          <p className="text-sm text-ink-secondary">Image unavailable.</p>
        )}
      </Modal>
    </ManagerShell>
  );
}
