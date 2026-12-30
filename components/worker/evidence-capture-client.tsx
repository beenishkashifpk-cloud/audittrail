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
  LocalDateTime,
  MilestoneStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import {
  estimateClientPreviewDistanceMeters,
  formatCoordinates,
} from "@/lib/domain/geofence";
import { canSubmitForMilestone } from "@/lib/domain/state-machine";
import {
  formatDistanceCompact,
  formatWorkerLocationLabel,
} from "@/lib/domain/worker-labels";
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
  loadError?: boolean;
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
  loadError = false,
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

  const requestedMilestone = React.useMemo(() => {
    if (!initialMilestoneId) return null;
    return (
      milestones.find((m) => m.milestone_id === initialMilestoneId) ?? null
    );
  }, [initialMilestoneId, milestones]);

  const requestedBlockedReason = React.useMemo(() => {
    if (!requestedMilestone) return null;
    const check = canSubmitForMilestone({
      status: requestedMilestone.status,
      submissionCount: requestedMilestone.submission_count,
      maxResubmissions: requestedMilestone.max_resubmissions,
    });
    return check.allowed ? null : (check.reason ?? null);
  }, [requestedMilestone]);

  const [dismissedBlocked, setDismissedBlocked] = React.useState(false);

  // Never silently fall back to another task/project when a link targets a blocked milestone.
  const defaultId = requestedBlockedReason
    ? ""
    : eligibleMilestones.find((m) => m.milestone_id === initialMilestoneId)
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
            "Location access is turned off. Allow location in your browser settings, then tap Refresh.",
        });
      } else {
        setGps({
          status: "unavailable",
          message:
            err.code === err.TIMEOUT
              ? "Location took too long to load. Step outside and tap Refresh."
              : "Could not read your GPS signal right now. Step outside and try again.",
        });
      }
    },
    []
  );

  // Triggered by user action (Refresh button)
  const requestGps = React.useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGps({
        status: "unavailable",
        message: "Location services are not supported on this device.",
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

  // Initial geolocation check (setState called only inside async callbacks)
  React.useEffect(() => {
    if (!selectedMilestone) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const timer = window.setTimeout(() => {
        setGps({
          status: "unavailable",
          message: "Location services are not supported on this device.",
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

  // Client-side preview distance (NEVER sent to or trusted by the server)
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

  // Live Camera Start (strict live capture via getUserMedia — no gallery fallback)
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
          "Camera could not be opened on this browser. Make sure you are using a secure HTTPS connection.",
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
            "Camera access is turned off. Allow camera access in your browser settings, then try again.",
        });
      } else {
        setCamera({
          status: "unavailable",
          message:
            "Could not start the camera. Close any other app using it and try again.",
        });
      }
    }
  }

  function captureFrameFromCamera() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setUploadError("Camera is still getting ready. Try taking the photo again.");
      return;
    }

    // Scale down large frames so uploads stay fast and reliable on mobile networks
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(64, Math.round(video.videoWidth * scale));
    const height = Math.max(64, Math.round(video.videoHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) {
      setUploadError("Could not process the photo on this browser. Please try again.");
      return;
    }

    ctx2d.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setUploadError("Could not save the photo. Please try again.");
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
    if (!selectedMilestone || camera.status !== "captured" || uploading) return;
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
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.ok) {
        setUploadError(
          json?.message ??
            "Could not send your photo right now. Your photo is still saved here — tap Try Sending Again."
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
        "Your connection dropped while sending. Your photo is still saved here — tap Try Sending Again when signal returns."
      );
    } finally {
      setUploading(false);
    }
  }

  const locationStepDone =
    gps.status !== "waiting" &&
    gps.status !== "idle" &&
    (!gpsHasWarningOrBlock || acknowledgeManualReview);
  const photoStepDone = camera.status === "captured";

  const canSubmit =
    Boolean(selectedMilestone) &&
    photoStepDone &&
    !uploading &&
    gps.status !== "waiting" &&
    gps.status !== "idle" &&
    (!gpsHasWarningOrBlock || acknowledgeManualReview);

  const submitHelperText = !selectedMilestone
    ? null
    : gps.status === "waiting" || gps.status === "idle"
    ? "Waiting for your location check to finish..."
    : gpsHasWarningOrBlock && !acknowledgeManualReview
    ? "Check the confirmation box under Your Location to continue."
    : !photoStepDone
    ? "Take a live photo above before sending."
    : null;

  return (
    <WorkerShell
      pageTitle="Take Photo"
      backHref="/worker"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto flex max-w-md flex-col gap-4 pb-8">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Could not load your assigned tasks right now. Try refreshing.
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </Alert>
        )}

        {receipt ? (
          /* Confirmed Receipt Card (shown only after server confirms) */
          <section className="flex flex-col gap-4 rounded-xl border border-verified bg-surface p-5 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--status-verified-bg)] text-verified">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Photo Sent
                </h2>
                <p className="text-xs text-ink-secondary">
                  Saved · Attempt #{receipt.attempt_number}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SystemVerificationPill status={receipt.system_verification_status} />
              <DuplicateStatusPill status={receipt.duplicate_status ?? "none"} />
              <MilestoneStatusPill status="submitted" />
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200/80 bg-canvas p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Distance from Site</span>
                <span className="telemetry font-semibold text-ink">
                  {receipt.distance_from_site_meters !== null
                    ? formatDistanceCompact(
                        receipt.distance_from_site_meters,
                        receipt.site_radius_meters
                      )
                    : "Unavailable (will be reviewed)"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Location Result</span>
                <span className="font-semibold text-ink">
                  {formatWorkerLocationLabel(receipt.location_status)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Confirmation ID</span>
                <span className="telemetry text-ink">
                  #{receipt.submission_id.slice(0, 8).toUpperCase()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">Time Received</span>
                <LocalDateTime
                  iso={receipt.received_at}
                  variant="dateTime"
                  className="telemetry text-ink"
                />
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

            <p className="text-xs leading-relaxed text-ink-secondary">
              {receipt.geofence_explanation} Your Manager will review this photo
              and mark the task Approved or ask for a retake.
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
              className="worker-btn-amber flex min-h-[48px] items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold"
            >
              Back to My Tasks
            </Link>
          </section>
        ) : requestedMilestone && requestedBlockedReason && !dismissedBlocked ? (
          <section
            aria-label="Task unavailable for photo upload"
            className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <MilestoneStatusPill status={requestedMilestone.status} />
              <Badge tone="neutral">{requestedMilestone.project_name}</Badge>
            </div>
            <div className="space-y-1">
              <h2 className="font-headline text-lg font-semibold text-ink">
                {requestedMilestone.status === "approved"
                  ? "Task Already Approved"
                  : requestedMilestone.status === "submitted"
                  ? "Already Sent for Review"
                  : "Photo Upload Not Available"}
              </h2>
              <p className="text-sm font-medium text-ink">
                {requestedMilestone.title}
              </p>
              <p className="text-xs text-ink-secondary">
                {requestedMilestone.site_name}
              </p>
            </div>
            <Alert tone="info">{requestedBlockedReason}</Alert>
            <div className="flex flex-col gap-2">
              {eligibleMilestones.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="field"
                  fullWidth
                  onClick={() => {
                    const nextId = eligibleMilestones[0]?.milestone_id ?? "";
                    setDismissedBlocked(true);
                    setSelectedId(nextId);
                    if (nextId) setGps({ status: "waiting" });
                    router.replace("/worker/capture", { scroll: false });
                  }}
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Choose Another Task
                </Button>
              )}
              <Link
                href="/worker/submissions"
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-canvas px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-slate-100"
              >
                View History
              </Link>
              <Link
                href="/worker"
                className="worker-btn-amber flex min-h-[48px] items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold"
              >
                Back to My Tasks
              </Link>
            </div>
          </section>
        ) : !selectedMilestone ? (
          <EmptyState
            icon={<Camera className="h-5 w-5" />}
            title="No tasks need a photo right now"
            description={
              requestedBlockedReason ??
              "Only assigned tasks that are waiting for a photo or need a retake can accept a new photo."
            }
            action={
              <Link
                href="/worker"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Back to My Tasks
              </Link>
            }
          />
        ) : (
          <>
            {/* Clear 3-step progress bar */}
            <ol
              aria-label="Photo submission steps"
              className="grid grid-cols-3 gap-2 text-center text-xs font-semibold"
            >
              <li className="rounded-lg border border-verified/30 bg-[var(--status-verified-bg)] px-2 py-2 text-[var(--status-verified-ink)]">
                1. Task ✓
              </li>
              <li
                className={`rounded-lg border px-2 py-2 ${
                  locationStepDone
                    ? "border-verified/30 bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)]"
                    : "border-slate-200 bg-surface text-ink"
                }`}
              >
                2. Location{locationStepDone ? " ✓" : ""}
              </li>
              <li
                className={`rounded-lg border px-2 py-2 ${
                  photoStepDone
                    ? "border-verified/30 bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)]"
                    : "border-slate-200 bg-surface text-ink-secondary"
                }`}
              >
                3. Photo{photoStepDone ? " ✓" : ""}
              </li>
            </ol>

            {/* Step 1: Task Details Card */}
            <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
              {eligibleMilestones.length > 1 && (
                <label className="space-y-1">
                  <span className="block text-xs font-semibold tracking-wide text-ink-secondary uppercase">
                    Choose Task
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
                    className="h-10 w-full rounded-lg border border-slate-200 bg-surface px-3 text-sm font-medium text-ink focus:border-accent focus:outline-none"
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
                  <LocalDateTime
                    iso={selectedMilestone.due_at}
                    variant="shortDate"
                    prefix="Due "
                  />
                </Badge>
              </div>

              <h2 className="font-headline text-lg font-semibold text-ink">
                {selectedMilestone.title}
              </h2>

              <p className="flex items-center gap-1.5 text-xs text-ink-secondary">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-verified" aria-hidden="true" />
                <span>
                  {selectedMilestone.site_name} · Within{" "}
                  <span className="telemetry font-semibold text-ink">
                    {selectedMilestone.site_radius_meters}m
                  </span>{" "}
                  of site
                </span>
              </p>

              {selectedMilestone.status === "rejected" &&
                selectedMilestone.review_notes && (
                  <Alert tone="danger" title="Why a retake is needed">
                    {selectedMilestone.review_notes}
                  </Alert>
                )}

              {selectedMilestone.description && (
                <details open className="border-t border-slate-200/80 pt-2.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-accent">
                    <span>What to Photograph</span>
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </summary>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                    {selectedMilestone.description}
                  </p>
                </details>
              )}
            </section>

            {/* Step 2: Your Location Card */}
            <section className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">
                  Your Location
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
                    aria-label="Refresh location"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-subtle cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Refresh
                  </button>
                </div>
              </div>

              {gps.status === "waiting" && (
                <Alert tone="info" title="Finding your location...">
                  Step outdoors or near a window for a stronger GPS signal.
                </Alert>
              )}

              {gps.status === "denied" && (
                <Alert tone="danger" title="Location Access Needed">
                  {gps.message}
                </Alert>
              )}

              {gps.status === "unavailable" && (
                <Alert tone="danger" title="GPS Signal Unavailable">
                  {gps.message}
                </Alert>
              )}

              {isLowAccuracy && gps.status === "locked" && (
                <Alert tone="warning" title="Weak GPS Signal">
                  Signal accuracy (±{gps.accuracyMeters}m) is weak for this
                  site&apos;s {selectedMilestone.site_radius_meters}m area. Step
                  outside and tap Refresh.
                </Alert>
              )}

              {isOutsideAdvisory && !isLowAccuracy && advisoryDistance !== null && (
                <Alert tone="danger" title="Too Far from Site">
                  You appear to be{" "}
                  {formatDistanceCompact(advisoryDistance)} from the site (must
                  be within {selectedMilestone.site_radius_meters}m). Move
                  closer and tap Refresh.
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-canvas p-3">
                <div>
                  <span className="text-xs text-ink-secondary">
                    Estimated Distance
                  </span>
                  <p
                    className={`telemetry mt-0.5 text-sm font-semibold ${
                      isOutsideAdvisory ? "text-danger" : "text-ink"
                    }`}
                  >
                    {gps.status === "waiting"
                      ? "Checking..."
                      : advisoryDistance !== null
                      ? formatDistanceCompact(
                          advisoryDistance,
                          selectedMilestone.site_radius_meters
                        )
                      : "Unavailable"}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-ink-secondary">
                    GPS Accuracy
                  </span>
                  <p className="telemetry mt-0.5 text-sm font-semibold text-ink">
                    {gps.status === "locked" ? `±${gps.accuracyMeters}m` : "—"}
                  </p>
                </div>
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-1 border-t border-slate-200/80 pt-2 text-xs">
                  <span className="telemetry text-ink-secondary">
                    {gps.status === "locked"
                      ? formatCoordinates(gps.latitude, gps.longitude)
                      : "Location not ready yet"}
                  </span>
                  <span className="font-medium text-ink-muted">
                    Checked again when you submit
                  </span>
                </div>
              </div>

              {gpsHasWarningOrBlock && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200/80 bg-canvas p-3 text-xs leading-relaxed text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={acknowledgeManualReview}
                    onChange={(e) => setAcknowledgeManualReview(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    I understand this photo will be flagged as{" "}
                    <strong className="text-ink">
                      {isOutsideAdvisory
                        ? "Outside site area"
                        : isLowAccuracy
                        ? "Weak GPS signal"
                        : "Needs location check"}
                    </strong>{" "}
                    so my Manager can double-check it.
                  </span>
                </label>
              )}
            </section>

            {/* Step 3: Live Camera Photo */}
            <section className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">
                  Take a Live Photo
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
                <Alert tone="danger" title="Camera Access Needed">
                  {camera.message}
                </Alert>
              )}

              {camera.status === "unavailable" && (
                <Alert tone="danger" title="Camera Unavailable">
                  {camera.message}
                </Alert>
              )}

              {camera.status === "streaming" ? (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-navy">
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
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={camera.previewUrl}
                      alt="Preview of your captured photo"
                      className="h-56 w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-ink-secondary">
                    <span className="telemetry">
                      {camera.width}×{camera.height}px ·{" "}
                      {Math.round(camera.blob.size / 1024)} KB JPEG
                    </span>
                    <span className="font-semibold text-verified">
                      Photo ready to send
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex h-44 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-slate-300 bg-canvas p-4 text-center">
                  <Camera className="h-7 w-7 text-ink-muted" aria-hidden="true" />
                  <p className="max-w-xs text-xs leading-relaxed text-ink-secondary">
                    Take a fresh photo using your camera (JPEG, PNG, or WebP,
                    up to 5 MB). Saved gallery photos are not allowed.
                  </p>
                  <Button
                    size="sm"
                    onClick={startLiveCamera}
                    className="worker-btn-amber min-h-[40px] border-0 text-[#102A43]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Open Camera
                  </Button>
                </div>
              )}

              <label className="space-y-1.5">
                <span className="block text-xs font-semibold text-ink">
                  Notes (Optional)
                </span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={workerNotes}
                  onChange={(e) => setWorkerNotes(e.target.value)}
                  placeholder="Add a short note about what is shown in the photo."
                  className="w-full rounded-lg border border-slate-200 bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </label>
            </section>

            {/* Upload Error Banner (keeps local photo safe for retry) */}
            {uploadError && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-danger bg-[var(--status-danger-bg)] p-4 text-xs text-[var(--status-danger-ink)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">Couldn&apos;t Send Photo</p>
                  <p>{uploadError}</p>
                </div>
              </div>
            )}

            {/* Primary Submit Dock */}
            <div className="space-y-2 pt-1">
              {!canSubmit && submitHelperText && (
                <p className="text-center text-xs text-ink-secondary">
                  {submitHelperText}
                </p>
              )}
              <Button
                size="field"
                fullWidth
                loading={uploading}
                disabled={!canSubmit}
                onClick={() => void handleSubmitEvidence()}
              >
                <CloudUpload className="h-5 w-5" aria-hidden="true" />
                <span>
                  {uploading
                    ? "Sending photo..."
                    : uploadError
                    ? "Try Sending Again"
                    : "Send Photo"}
                </span>
              </Button>
            </div>
          </>
        )}
      </div>
    </WorkerShell>
  );
}
