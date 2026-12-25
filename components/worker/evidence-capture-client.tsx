"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  Crosshair,
  MapPin,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { WorkerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  DuplicateStatusPill,
  EmptyState,
  MilestoneStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import {
  estimateClientPreviewDistanceMeters,
  formatCoordinates,
} from "@/lib/domain/geofence";
import { canSubmitForMilestone } from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import type { WorkerAssignedMilestone } from "./worker-dashboard-client";

type GpsState =
  | { status: "idle" }
  | { status: "waiting" }
  | { status: "denied"; message: string }
  | { status: "unavailable"; message: string }
  | {
      status: "locked";
      latitude: number;
      longitude: number;
      accuracyMeters: number;
      capturedAt: string;
    };

type CameraState =
  | { status: "idle" }
  | { status: "streaming" }
  | { status: "denied"; message: string }
  | { status: "unavailable"; message: string }
  | {
      status: "captured";
      blob: Blob;
      previewUrl: string;
      width: number;
      height: number;
      capturedAt: string;
      idempotencyKey: string;
    };

interface ServerReceipt {
  submission_id: string;
  attempt_number: number;
  received_at: string;
  distance_from_site_meters: number | null;
  site_radius_meters: number;
  gps_accuracy_meters: number | null;
  location_status: LocationStatus;
  duplicate_status?: DuplicateStatus;
  duplicate_hamming_distance?: number | null;
  duplicate_similarity_percent?: number | null;
  duplicate_explanation?: string;
  phash_hex?: string;
  sha256: string;
  system_verification_status: SystemVerificationStatus;
  geofence_explanation: string;
  replayed?: boolean;
}

export interface EvidenceCaptureClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  milestones: WorkerAssignedMilestone[];
  initialMilestoneId?: string;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ev-${crypto.randomUUID()}`;
  }
  return `ev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function EvidenceCaptureClient({
  userName,
  userEmail,
  authorizedRoles,
  milestones,
  initialMilestoneId,
}: EvidenceCaptureClientProps) {
  const router = useRouter();
  const [submittedMilestoneIds, setSubmittedMilestoneIds] = React.useState<
    string[]
  >([]);

  const eligibleMilestones = React.useMemo(
    () =>
      milestones.filter(
        (m) =>
          !submittedMilestoneIds.includes(m.milestone_id) &&
          canSubmitForMilestone({
            status: m.status,
            submissionCount: m.submission_count,
            maxResubmissions: m.max_resubmissions,
          }).allowed
      ),
    [milestones, submittedMilestoneIds]
  );

  const requestedBlockedReason = React.useMemo(() => {
    if (!initialMilestoneId) return null;
    const requested = milestones.find(
      (m) => m.milestone_id === initialMilestoneId
    );
    if (!requested) return null;
    const check = canSubmitForMilestone({
      status: requested.status,
      submissionCount: requested.submission_count,
      maxResubmissions: requested.max_resubmissions,
    });
    return check.allowed ? null : (check.reason ?? null);
  }, [initialMilestoneId, milestones]);

  const defaultId =
    eligibleMilestones.find((m) => m.milestone_id === initialMilestoneId)
      ?.milestone_id ??
    eligibleMilestones[0]?.milestone_id ??
    "";

  const [selectedId, setSelectedId] = React.useState<string>(defaultId);
  const selectedMilestone =
    eligibleMilestones.find((m) => m.milestone_id === selectedId) ?? null;

  const [gps, setGps] = React.useState<GpsState>(() =>
    defaultId ? { status: "waiting" } : { status: "idle" }
  );
  const [camera, setCamera] = React.useState<CameraState>({ status: "idle" });
  const [workerNotes, setWorkerNotes] = React.useState("");
  const [acknowledgeManualReview, setAcknowledgeManualReview] =
    React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<ServerReceipt | null>(null);
  const [cameraReady, setCameraReady] = React.useState(false);

  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const previewUrlRef = React.useRef<string | null>(null);

  const revokeCurrentPreview = React.useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  const stopCameraStream = React.useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const attachVideoElement = React.useCallback(
    (node: HTMLVideoElement | null) => {
      videoRef.current = node;
      if (node && streamRef.current) {
        if (node.srcObject !== streamRef.current) {
          node.srcObject = streamRef.current;
        }
        if (node.videoWidth > 0 && node.videoHeight > 0) {
          setCameraReady(true);
        }
        void node.play().catch(() => {});
      }
    },
    []
  );

  React.useEffect(() => {
    if (camera.status === "streaming" && videoRef.current && streamRef.current) {
      const videoEl = videoRef.current;
      if (videoEl.srcObject !== streamRef.current) {
        videoEl.srcObject = streamRef.current;
      }
      if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        setCameraReady(true);
      }
      void videoEl.play().catch(() => {});
    }
  }, [camera.status]);

  React.useEffect(() => {
    return () => {
      stopCameraStream();
      revokeCurrentPreview();
    };
  }, [stopCameraStream, revokeCurrentPreview]);

  const handleGeolocationSuccess = React.useCallback((pos: GeolocationPosition) => {
    setGps({
      status: "locked",
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracyMeters: Math.round(pos.coords.accuracy * 10) / 10,
      capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
    });
  }, []);

  const handleGeolocationError = React.useCallback(
    (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setGps({
          status: "denied",
          message:
            "Location permission was denied. Allow location access in your browser settings to verify site proximity.",
        });
      } else {
        setGps({
          status: "unavailable",
          message:
            err.code === err.TIMEOUT
              ? "GPS timed out. Move to an open area with clear sky and retry."
              : "GPS signal is currently unavailable on this device.",
        });
      }
    },
    []
  );

  // Triggered by user action (Refresh GPS button)
  const requestGps = React.useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGps({
        status: "unavailable",
        message: "Geolocation is not supported on this browser/device.",
      });
      return;
    }
    setGps({ status: "waiting" });
    navigator.geolocation.getCurrentPosition(
      handleGeolocationSuccess,
      handleGeolocationError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, [handleGeolocationSuccess, handleGeolocationError]);

  // Initial external geolocation subscription (setState called only inside async callbacks)
  React.useEffect(() => {
    if (!selectedMilestone) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const timer = window.setTimeout(() => {
        setGps({
          status: "unavailable",
          message: "Geolocation is not supported on this browser/device.",
        });
      }, 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!cancelled) handleGeolocationSuccess(pos);
      },
      (err) => {
        if (!cancelled) handleGeolocationError(err);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
    return () => {
      cancelled = true;
    };
  }, [selectedMilestone, handleGeolocationSuccess, handleGeolocationError]);

  // Client-side advisory preview metrics (NEVER sent to or trusted by the server!)
  const advisoryDistance =
    gps.status === "locked" && selectedMilestone
      ? estimateClientPreviewDistanceMeters(
          gps.latitude,
          gps.longitude,
          selectedMilestone.site_latitude,
          selectedMilestone.site_longitude
        )
      : null;

  const isLowAccuracy =
    gps.status === "locked" &&
    selectedMilestone !== null &&
    ((selectedMilestone.max_acceptable_gps_accuracy_meters !== null &&
      gps.accuracyMeters > selectedMilestone.max_acceptable_gps_accuracy_meters) ||
      gps.accuracyMeters > selectedMilestone.site_radius_meters);

  const isOutsideAdvisory =
    advisoryDistance !== null &&
    selectedMilestone !== null &&
    advisoryDistance > selectedMilestone.site_radius_meters;

  const gpsHasWarningOrBlock =
    gps.status === "denied" ||
    gps.status === "unavailable" ||
    isLowAccuracy ||
    isOutsideAdvisory;

  // Live Camera Start (strict live capture via getUserMedia — no silent gallery fallback!)
  async function startLiveCamera() {
    setUploadError(null);
    stopCameraStream();

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCamera({
        status: "unavailable",
        message:
          "Live camera access is unavailable. On mobile browsers, camera capture requires a secure HTTPS connection (or localhost).",
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraReady(false);
      setCamera({ status: "streaming" });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCamera({
          status: "denied",
          message:
            "Camera permission denied. Live camera capture is required—enable camera access in browser settings and retry.",
        });
      } else {
        setCamera({
          status: "unavailable",
          message:
            "Unable to start live camera. Ensure no other app is using the camera and that the page is served over HTTPS.",
        });
      }
    }
  }

  function captureFrameFromCamera() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setUploadError("Camera stream is still warming up. Try capturing again.");
      return;
    }

    // Scale down large frames so payload stays comfortably below Vercel 4.5 MB limit
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(64, Math.round(video.videoWidth * scale));
    const height = Math.max(64, Math.round(video.videoHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) {
      setUploadError("Unable to initialize image canvas on this browser.");
      return;
    }

    ctx2d.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setUploadError("Failed to encode captured frame. Please try again.");
          return;
        }
        stopCameraStream();
        revokeCurrentPreview();
        const previewUrl = URL.createObjectURL(blob);
        previewUrlRef.current = previewUrl;
        setCamera({
          status: "captured",
          blob,
          previewUrl,
          width,
          height,
          capturedAt: new Date().toISOString(),
          idempotencyKey: generateIdempotencyKey(),
        });
        setUploadError(null);
      },
      "image/jpeg",
      0.82
    );
  }

  function retakePhoto() {
    revokeCurrentPreview();
    setCamera({ status: "idle" });
    setUploadError(null);
    void startLiveCamera();
  }

  function handleCaptureNextMilestone() {
    stopCameraStream();
    revokeCurrentPreview();
    const nextMilestoneId = eligibleMilestones[0]?.milestone_id ?? "";
    setReceipt(null);
    setCamera({ status: "idle" });
    setWorkerNotes("");
    setUploadError(null);
    setAcknowledgeManualReview(false);
    setSelectedId(nextMilestoneId);
  }

  async function handleSubmitEvidence() {
    if (!selectedMilestone || camera.status !== "captured") return;
    setUploadError(null);
    setUploading(true);

    try {
      const form = new FormData();
      form.append("milestoneId", selectedMilestone.milestone_id);
      form.append("idempotencyKey", camera.idempotencyKey);
      form.append("capturedAt", camera.capturedAt);
      form.append("workerNotes", workerNotes.trim());
      form.append("file", camera.blob, "live-capture.jpg");

      if (gps.status === "locked") {
        form.append("latitude", String(gps.latitude));
        form.append("longitude", String(gps.longitude));
        form.append("gpsAccuracyMeters", String(gps.accuracyMeters));
      }

      const res = await fetch("/api/worker/submissions", {
        method: "POST",
        body: form,
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        setUploadError(
          json?.message ??
            "Evidence upload failed. Your captured photo is still saved locally—tap Retry Upload."
        );
        return;
      }

      // Show receipt ONLY after authoritative server confirmation
      setSubmittedMilestoneIds((prev) =>
        prev.includes(selectedMilestone.milestone_id)
          ? prev
          : [...prev, selectedMilestone.milestone_id]
      );
      setReceipt({
        ...json.data,
        replayed: Boolean(json.replayed),
      });
      router.refresh();
    } catch {
      setUploadError(
        "Network connection dropped during upload. Your captured photo is preserved locally—tap Retry Upload when signal returns."
      );
    } finally {
      setUploading(false);
    }
  }

  const canSubmit =
    Boolean(selectedMilestone) &&
    camera.status === "captured" &&
    !uploading &&
    gps.status !== "waiting" &&
    gps.status !== "idle" &&
    (!gpsHasWarningOrBlock || acknowledgeManualReview);

  return (
    <WorkerShell
      pageTitle="Submit Evidence"
      backHref="/worker"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto flex max-w-md flex-col gap-4 pb-8">
        {receipt ? (
          /* Server-Confirmed Receipt Card (never shown before server confirms!) */
          <section className="flex flex-col gap-4 rounded-xl border border-verified bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--status-verified-bg)] text-verified">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Evidence Submitted
                </h2>
                <p className="text-xs text-ink-secondary">
                  Confirmed by server · Attempt #{receipt.attempt_number}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SystemVerificationPill status={receipt.system_verification_status} />
              <DuplicateStatusPill status={receipt.duplicate_status ?? "none"} />
              <MilestoneStatusPill status="submitted" />
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-canvas p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Site Distance Check</span>
                <span className="telemetry font-semibold text-ink">
                  {receipt.distance_from_site_meters !== null
                    ? `${receipt.distance_from_site_meters}m / ${receipt.site_radius_meters}m`
                    : "Unavailable (Manual Review)"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Location Signal</span>
                <span className="telemetry font-semibold text-ink">
                  {receipt.location_status}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Confirmation ID</span>
                <span className="telemetry text-ink">
                  #{receipt.submission_id.slice(0, 8).toUpperCase()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Server Receipt Time</span>
                <span suppressHydrationWarning className="telemetry text-ink">
                  {new Date(receipt.received_at).toLocaleString()}
                </span>
              </div>
            </div>

            {receipt.duplicate_explanation && (
              <Alert
                tone={
                  receipt.duplicate_status === "exact_match"
                    ? "danger"
                    : receipt.duplicate_status === "similar_match"
                    ? "warning"
                    : "info"
                }
              >
                {receipt.duplicate_explanation}
              </Alert>
            )}

            <p className="text-xs text-ink-secondary leading-relaxed">
              {receipt.geofence_explanation} A project manager must still review
              and approve the evidence before milestone completion.
            </p>

            {eligibleMilestones.length > 0 && (
              <Button
                variant="secondary"
                size="field"
                fullWidth
                onClick={handleCaptureNextMilestone}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Capture Next Milestone
              </Button>
            )}

            <Link
              href="/worker"
              className="flex min-h-[48px] items-center justify-center rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white hover:bg-accent-hover"
            >
              Return to My Milestones
            </Link>
          </section>
        ) : !selectedMilestone ? (
          <EmptyState
            icon={<Camera className="h-5 w-5" />}
            title="No milestones ready for capture"
            description={
              requestedBlockedReason ??
              "Only assigned milestones in Pending or Rejected status within project resubmission limits can accept new live evidence submissions."
            }
            action={
              <Link
                href="/worker"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white"
              >
                Back to My Milestones
              </Link>
            }
          />
        ) : (
          <>
            {/* Milestone Selector & Context Card (Stitch v2) */}
            <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)]">
              {eligibleMilestones.length > 1 && (
                <label className="space-y-1">
                  <span className="block text-[11px] font-semibold text-ink-secondary uppercase">
                    Select Assigned Milestone
                  </span>
                  <select
                    value={selectedId}
                    onChange={(e) => {
                      stopCameraStream();
                      revokeCurrentPreview();
                      setCamera({ status: "idle" });
                      setSelectedId(e.target.value);
                      setUploadError(null);
                      setAcknowledgeManualReview(false);
                    }}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-ink"
                  >
                    {eligibleMilestones.map((m) => (
                      <option key={m.milestone_id} value={m.milestone_id}>
                        {m.title} ({m.site_name})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-accent">
                  {selectedMilestone.project_name}
                </span>
                <Badge tone="warning">
                  Due{" "}
                  <span suppressHydrationWarning>
                    {new Date(selectedMilestone.due_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "2-digit",
                    })}
                  </span>
                </Badge>
              </div>

              <h2 className="font-headline text-lg font-semibold text-ink">
                {selectedMilestone.title}
              </h2>

              <p className="flex items-center gap-1.5 text-xs text-ink-secondary">
                <MapPin className="h-3.5 w-3.5 text-verified" aria-hidden="true" />
                {selectedMilestone.site_name} ·{" "}
                <span className="telemetry font-semibold text-ink">
                  {selectedMilestone.site_radius_meters}m
                </span>{" "}
                configured radius
              </p>

              {selectedMilestone.status === "rejected" &&
                selectedMilestone.review_notes && (
                  <Alert tone="danger" title="Previous Submission Rejected">
                    {selectedMilestone.review_notes}
                  </Alert>
                )}

              {selectedMilestone.description && (
                <details className="border-t border-border pt-2.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-accent">
                    <span>Milestone Instructions</span>
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </summary>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                    {selectedMilestone.description}
                  </p>
                </details>
              )}
            </section>

            {/* Dual Verification & Live GPS Telemetry Card */}
            <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  GPS Signal Preview
                </span>
                <div className="flex items-center gap-1.5">
                  <SystemVerificationPill
                    status={
                      gps.status === "waiting" || gps.status === "idle"
                        ? "pending"
                        : gps.status === "denied" ||
                          gps.status === "unavailable" ||
                          isOutsideAdvisory
                        ? "failed"
                        : isLowAccuracy
                        ? "needs_review"
                        : "passed"
                    }
                  />
                  <button
                    type="button"
                    onClick={requestGps}
                    aria-label="Refresh GPS location"
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs font-semibold text-ink-secondary hover:bg-subtle cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                </div>
              </div>

              {gps.status === "waiting" && (
                <Alert tone="info" title="Waiting for GPS Lock">
                  Acquiring high-accuracy site coordinates… stay outdoors for a
                  stronger satellite lock.
                </Alert>
              )}

              {gps.status === "denied" && (
                <Alert tone="danger" title="Location Permission Denied">
                  {gps.message}
                </Alert>
              )}

              {gps.status === "unavailable" && (
                <Alert tone="danger" title="GPS Signal Unavailable">
                  {gps.message}
                </Alert>
              )}

              {isLowAccuracy && gps.status === "locked" && (
                <Alert tone="warning" title="Low GPS Accuracy">
                  Reported accuracy (±{gps.accuracyMeters}m) is too coarse for
                  this site&apos;s {selectedMilestone.site_radius_meters}m
                  radius. Tap Refresh in an open area.
                </Alert>
              )}

              {isOutsideAdvisory && !isLowAccuracy && (
                <Alert tone="danger" title="Outside Configured Site Radius">
                  Estimated distance ({advisoryDistance}m) exceeds this
                  site&apos;s {selectedMilestone.site_radius_meters}m radius.
                  Move closer to the site boundary and refresh GPS.
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-canvas p-3">
                <div>
                  <span className="text-[11px] text-ink-secondary">
                    Est. Distance (Server Verifies)
                  </span>
                  <p
                    className={`telemetry mt-0.5 text-sm font-semibold ${
                      isOutsideAdvisory ? "text-danger" : "text-ink"
                    }`}
                  >
                    {gps.status === "waiting"
                      ? "Acquiring..."
                      : advisoryDistance !== null
                      ? `${advisoryDistance}m / ${selectedMilestone.site_radius_meters}m`
                      : "Unavailable"}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-ink-secondary">
                    Reported Accuracy
                  </span>
                  <p className="telemetry mt-0.5 text-sm font-semibold text-ink">
                    {gps.status === "locked" ? `±${gps.accuracyMeters}m` : "—"}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-between border-t border-border pt-2 text-[11px]">
                  <span className="telemetry text-ink-secondary">
                    {gps.status === "locked"
                      ? formatCoordinates(gps.latitude, gps.longitude)
                      : "No coordinates locked"}
                  </span>
                  <span className="font-semibold text-ink-muted">
                    Verified at site boundary on submit
                  </span>
                </div>
              </div>

              {gpsHasWarningOrBlock && (
                <label className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas p-3 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acknowledgeManualReview}
                    onChange={(e) => setAcknowledgeManualReview(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-border-strong"
                  />
                  <span>
                    I understand the server will flag this submission as{" "}
                    <strong className="text-ink">
                      {isOutsideAdvisory
                        ? "Outside Radius"
                        : isLowAccuracy
                        ? "Low GPS Accuracy"
                        : "GPS Manual Review"}
                    </strong>{" "}
                    for explicit Manager inspection.
                  </span>
                </label>
              )}
            </section>

            {/* Live Camera Capture Section (Strict Live Capture — No Silent Gallery Fallback) */}
            <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Live Camera Evidence (Required)
                </span>
                {camera.status === "captured" && (
                  <button
                    type="button"
                    onClick={retakePhoto}
                    className="inline-flex min-h-[36px] items-center gap-1 px-2 text-xs font-semibold text-accent hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retake
                  </button>
                )}
              </div>

              {camera.status === "denied" && (
                <Alert tone="danger" title="Camera Permission Denied">
                  {camera.message}
                </Alert>
              )}

              {camera.status === "unavailable" && (
                <Alert tone="danger" title="Live Camera Unavailable">
                  {camera.message}
                </Alert>
              )}

              {camera.status === "streaming" ? (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-lg border border-border bg-navy">
                    <video
                      ref={attachVideoElement}
                      playsInline
                      muted
                      autoPlay
                      onLoadedMetadata={() => setCameraReady(true)}
                      onPlaying={() => setCameraReady(true)}
                      className="h-64 w-full object-cover"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Button
                      variant="secondary"
                      size="field"
                      onClick={() => {
                        stopCameraStream();
                        setCamera({ status: "idle" });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="field"
                      disabled={!cameraReady}
                      onClick={captureFrameFromCamera}
                    >
                      <Camera className="h-5 w-5" aria-hidden="true" />
                      {cameraReady ? "Capture" : "Starting Camera..."}
                    </Button>
                  </div>
                </div>
              ) : camera.status === "captured" ? (
                <div className="space-y-2">
                  <div className="overflow-hidden rounded-lg border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={camera.previewUrl}
                      alt="Captured milestone evidence preview"
                      className="h-56 w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-ink-secondary">
                    <span className="telemetry">
                      {camera.width}×{camera.height}px ·{" "}
                      {Math.round(camera.blob.size / 1024)} KB JPEG
                    </span>
                    <span className="font-semibold text-verified">
                      Live frame captured
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex h-44 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border-strong bg-canvas p-4 text-center">
                  <Camera className="h-7 w-7 text-ink-muted" aria-hidden="true" />
                  <p className="text-xs text-ink-secondary">
                    Live camera capture is required. Gallery file uploads are
                    disabled to preserve evidence integrity.
                  </p>
                  <Button size="sm" onClick={startLiveCamera}>
                    <Crosshair className="h-4 w-4" aria-hidden="true" />
                    Open Live Camera
                  </Button>
                </div>
              )}

              <label className="space-y-1.5">
                <span className="block text-xs font-semibold text-ink">
                  Field Notes (Optional)
                </span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={workerNotes}
                  onChange={(e) => setWorkerNotes(e.target.value)}
                  placeholder="Describe work completed or site conditions visible in the photo."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </label>
            </section>

            {/* Upload Error Banner (Preserves Local Captured Photo for Safe Retry) */}
            {uploadError && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-danger bg-[var(--status-danger-bg)] p-4 text-xs text-[var(--status-danger-ink)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">Evidence Upload Failed</p>
                  <p>{uploadError}</p>
                </div>
              </div>
            )}

            {/* Primary Mobile Submit Action Dock (>= 48px) */}
            <div className="pt-1">
              <Button
                size="field"
                fullWidth
                loading={uploading}
                disabled={!canSubmit}
                onClick={handleSubmitEvidence}
              >
                <CloudUpload className="h-5 w-5" aria-hidden="true" />
                <span>
                  {uploading
                    ? "Validating & Uploading Privately..."
                    : uploadError
                    ? "Retry Upload"
                    : "Submit Milestone Photo"}
                </span>
              </Button>
            </div>
          </>
        )}
      </div>
    </WorkerShell>
  );
}
