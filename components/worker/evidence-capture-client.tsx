"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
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
  WorkerActionButton,
  useWorkerActionSuccess,
} from "./worker-interactive";
import {
  Alert,
  Badge,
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
  formatPlainDistance,
  sanitizeUserFacingDescription,
  sanitizeWorkerRetakeNote,
} from "@/lib/domain/display-text";
import {
  formatDistanceCompact,
  formatWorkerLocationLabel,
} from "@/lib/domain/worker-labels";
import type {
  WorkerGuidanceResponse,
  WorkerPhotoCheckResult,
} from "@/lib/domain/worker-ai";
import {
  WorkerPreSubmitPhotoCheckPanel,
  WorkerSubmissionGuidancePanel,
} from "./worker-capture-ai-panels";
import type {
  DuplicateStatus,
  LocationStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import type { WorkerAssignedMilestone } from "./worker-dashboard-client";

type GpsState =
  | { status: "idle" }
  | { status: "waiting" }
  | { status: "denied"; message: string; permanentlyDenied?: boolean }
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
  aiEnabled?: boolean;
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
  aiEnabled = false,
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

  const [gps, setGps] = React.useState<GpsState>({ status: "idle" });
  const [camera, setCamera] = React.useState<CameraState>({ status: "idle" });
  const [workerNotes, setWorkerNotes] = React.useState("");
  const [acknowledgeManualReview, setAcknowledgeManualReview] =
    React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [receipt, setReceipt] = React.useState<ServerReceipt | null>(null);
  const {
    succeeded: uploadSucceeded,
    markSuccess: markUploadSucceeded,
    resetSuccess: resetUploadSucceeded,
  } = useWorkerActionSuccess(1200);
  const [cameraReady, setCameraReady] = React.useState(false);
  const [photoChecking, setPhotoChecking] = React.useState(false);
  const [photoCheckResult, setPhotoCheckResult] =
    React.useState<WorkerPhotoCheckResult | null>(null);
  const [photoCheckError, setPhotoCheckError] = React.useState<string | null>(
    null
  );
  const {
    succeeded: photoCheckSucceeded,
    markSuccess: markPhotoCheckSucceeded,
    resetSuccess: resetPhotoCheckSucceeded,
  } = useWorkerActionSuccess();
  const [guidanceByMilestone, setGuidanceByMilestone] = React.useState<
    Record<string, WorkerGuidanceResponse>
  >({});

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
          message: "Turn on location, then tap Try again.",
          permanentlyDenied: true,
        });
      } else {
        setGps({
          status: "unavailable",
          message:
            err.code === err.TIMEOUT
              ? "Location took too long. Step outside and tap Try again."
              : "Location is unavailable. Turn on location and try again.",
        });
      }
    },
    []
  );

  // Triggered explicitly by user tap ("Share Location" / "Try again")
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

  // Only auto-fetch location without a button tap if browser permission was
  // already granted; otherwise wait for user action after showing our explanation.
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
    async function checkPermissionAndLocate() {
      try {
        if (navigator.permissions?.query) {
          const perm = await navigator.permissions.query({
            name: "geolocation",
          });
          if (cancelled) return;
          if (perm.state === "denied") {
            setGps({
              status: "denied",
              message: "Turn on location, then tap Try again.",
              permanentlyDenied: true,
            });
            return;
          }
          if (perm.state === "prompt") {
            // Stay in "idle" so Worker reads "We use location to confirm you're at the site."
            // before tapping Share Location.
            setGps({ status: "idle" });
            return;
          }
        }
      } catch {
        // Fallback when Permissions API is not supported
      }

      if (cancelled) return;
      setGps({ status: "waiting" });
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!cancelled) handleGeolocationSuccess(pos);
        },
        (err) => {
          if (!cancelled) handleGeolocationError(err);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    }

    void checkPermissionAndLocate();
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
        setPhotoCheckResult(null);
        setPhotoCheckError(null);
        resetPhotoCheckSucceeded();
        resetUploadSucceeded();
        setUploadError(null);
      },
      "image/jpeg",
      0.82
    );
  }

  function retakePhoto() {
    revokeCurrentPreview();
    setCamera({ status: "idle" });
    setPhotoCheckResult(null);
    setPhotoCheckError(null);
    resetPhotoCheckSucceeded();
    resetUploadSucceeded();
    setUploadError(null);
    void startLiveCamera();
  }

  async function handleRunPhotoCheck() {
    if (!selectedMilestone || camera.status !== "captured" || photoChecking) {
      return;
    }
    setPhotoChecking(true);
    setPhotoCheckError(null);
    resetPhotoCheckSucceeded();
    try {
      const form = new FormData();
      form.append("milestoneId", selectedMilestone.milestone_id);
      form.append("file", camera.blob, "live-capture.jpg");

      const res = await fetch("/api/worker/ai/photo-check", {
        method: "POST",
        body: form,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data?.result) {
        setPhotoCheckError(
          typeof json?.message === "string"
            ? json.message
            : "We couldn't check this photo right now. You can still submit it."
        );
        return;
      }
      setPhotoCheckResult(json.data.result as WorkerPhotoCheckResult);
      markPhotoCheckSucceeded();
    } catch {
      setPhotoCheckError(
        "We couldn't check this photo right now. You can still submit it."
      );
    } finally {
      setPhotoChecking(false);
    }
  }

  function handleCaptureNextMilestone() {
    stopCameraStream();
    revokeCurrentPreview();
    const nextMilestoneId = eligibleMilestones[0]?.milestone_id ?? "";
    setReceipt(null);
    setCamera({ status: "idle" });
    setPhotoCheckResult(null);
    setPhotoCheckError(null);
    resetPhotoCheckSucceeded();
    resetUploadSucceeded();
    setWorkerNotes("");
    setUploadError(null);
    setAcknowledgeManualReview(false);
    setSelectedId(nextMilestoneId);
  }

  async function handleSubmitEvidence() {
    if (!selectedMilestone || camera.status !== "captured" || uploading) return;
    setUploadError(null);
    resetUploadSucceeded();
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
      markUploadSucceeded();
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
    gps.status === "locked" && !isLowAccuracy && !isOutsideAdvisory;
  const locationChecked = gps.status !== "idle" && gps.status !== "waiting";
  const photoStepDone = camera.status === "captured";

  const canSubmit =
    Boolean(selectedMilestone) &&
    photoStepDone &&
    !uploading &&
    locationChecked &&
    (!gpsHasWarningOrBlock || acknowledgeManualReview);

  const submitHelperText = !selectedMilestone
    ? null
    : gps.status === "idle"
    ? "Tap Share Location above to continue."
    : gps.status === "waiting"
    ? "Checking location..."
    : !photoStepDone
    ? "Take a photo first."
    : gpsHasWarningOrBlock && !acknowledgeManualReview
    ? "Tick the confirmation box above to send."
    : null;

  const safeRetakeNote = selectedMilestone
    ? sanitizeWorkerRetakeNote(selectedMilestone.review_notes)
    : null;
  const safeTaskDescription = selectedMilestone
    ? sanitizeUserFacingDescription(selectedMilestone.description)
    : null;

  const locationBadgeInfo = (() => {
    if (gps.status === "idle") {
      return {
        label: "Turn on location",
        cls: "bg-[#EDF2F7] text-[#102A43] border-[#CBD5E1]",
      };
    }
    if (gps.status === "waiting") {
      return {
        label: "Checking location",
        cls: "bg-[#EDF2F7] text-[#102A43] border-[#CBD5E1]",
      };
    }
    if (gps.status === "denied") {
      return {
        label: "Turn on location",
        cls: "bg-[#FEECEB] text-[#8A1B12] border-[#F6C2BE]",
      };
    }
    if (gps.status === "unavailable") {
      return {
        label: "Location needs review",
        cls: "bg-[#FEECEB] text-[#8A1B12] border-[#F6C2BE]",
      };
    }
    if (isLowAccuracy) {
      return {
        label: "Weak signal",
        cls: "bg-[#FEF7E0] text-[#78350F] border-[#F4D685]",
      };
    }
    if (isOutsideAdvisory) {
      return {
        label: "Location needs review",
        cls: "bg-[#FEF7E0] text-[#78350F] border-[#F4D685]",
      };
    }
    return {
      label: "Location ready",
      cls: "bg-[#E6F4F2] text-[#0B5F59] border-[#B2DFD9]",
    };
  })();

  return (
    <WorkerShell
      pageTitle="Take Photo"
      backHref="/worker"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto flex max-w-lg flex-col gap-3.5 pb-8">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Could not load your assigned tasks right now. Try refreshing.
              </span>
              <WorkerActionButton
                tone="glass"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </WorkerActionButton>
            </div>
          </Alert>
        )}

        {receipt ? (
          /* Confirmed Receipt Card (shown ONLY after server confirms) */
          <section className="worker-card flex flex-col gap-4 border-t-4 border-t-[#0F766E] p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--status-verified-bg)] text-verified">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-headline text-lg font-bold text-[#102A43]">
                  Sent! Your manager will check it.
                </h2>
                <p className="text-xs font-medium text-[#52677D]">
                  Work photo saved cleanly.
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Receipt number</span>
                <span className="telemetry font-bold text-[#102A43]">
                  #{receipt.submission_id.slice(0, 8).toUpperCase()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Location</span>
                <span className="font-semibold text-[#102A43]">
                  {formatWorkerLocationLabel(receipt.location_status)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#52677D]">Sent time</span>
                <LocalDateTime
                  iso={receipt.received_at}
                  variant="dateTime"
                  className="telemetry font-medium text-[#102A43]"
                />
              </div>
            </div>

            {receipt.duplicate_explanation &&
              receipt.duplicate_status !== "none" && (
                <Alert
                  tone={
                    receipt.duplicate_status === "exact_match"
                      ? "danger"
                      : "warning"
                  }
                >
                  {receipt.duplicate_explanation}
                </Alert>
              )}

            <details className="border-t border-[#D9E2EC] pt-2 text-xs text-[#334E68]">
              <summary className="worker-summary-btn cursor-pointer list-none gap-1.5 px-2 -mx-2 text-sm text-[#0F766E] hover:bg-[#E6F4F2]/70">
                <span>Details</span>
                <ChevronDown
                  className="worker-chevron h-4 w-4"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-2 space-y-2 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <SystemVerificationPill status={receipt.system_verification_status} />
                  <DuplicateStatusPill status={receipt.duplicate_status ?? "none"} />
                  <MilestoneStatusPill status="submitted" />
                </div>
                <p>
                  Distance from site:{" "}
                  <span className="telemetry font-semibold text-[#102A43]">
                    {receipt.distance_from_site_meters !== null
                      ? formatDistanceCompact(
                          receipt.distance_from_site_meters,
                          receipt.site_radius_meters
                        )
                      : "Location not captured"}
                  </span>
                </p>
                <p>Photo upload #{receipt.attempt_number}</p>
              </div>
            </details>

            {eligibleMilestones.length > 0 && (
              <WorkerActionButton
                tone="glass"
                size="field"
                fullWidth
                shimmer
                onClick={handleCaptureNextMilestone}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Next task
              </WorkerActionButton>
            )}

            <Link
              href="/worker"
              className="worker-btn-amber worker-btn-shimmer flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-semibold"
            >
              <ArrowLeft
                className="worker-arrow-left h-4 w-4"
                aria-hidden="true"
              />
              <span>Back to My Tasks</span>
            </Link>
          </section>
        ) : requestedMilestone && requestedBlockedReason && !dismissedBlocked ? (
          <section
            aria-label="Task unavailable for photo upload"
            className="worker-card flex flex-col gap-4 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <MilestoneStatusPill status={requestedMilestone.status} />
              <Badge tone="neutral">{requestedMilestone.project_name}</Badge>
            </div>
            <div className="space-y-1">
              <h2 className="font-headline text-lg font-bold text-[#102A43]">
                {requestedMilestone.status === "approved"
                  ? "Task Already Approved"
                  : requestedMilestone.status === "submitted"
                  ? "Already Sent for Review"
                  : "Photo Upload Not Available"}
              </h2>
              <p className="text-sm font-semibold text-[#102A43]">
                {requestedMilestone.title}
              </p>
              <p className="text-xs text-[#52677D]">
                {requestedMilestone.site_name}
              </p>
            </div>
            <Alert tone="info">{requestedBlockedReason}</Alert>
            <div className="flex flex-col gap-2.5">
              {eligibleMilestones.length > 0 && (
                <WorkerActionButton
                  tone="glass"
                  size="field"
                  fullWidth
                  shimmer
                  onClick={() => {
                    const nextId = eligibleMilestones[0]?.milestone_id ?? "";
                    setDismissedBlocked(true);
                    setSelectedId(nextId);
                    router.replace("/worker/capture", { scroll: false });
                  }}
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Choose Another Task
                </WorkerActionButton>
              )}
              <Link
                href="/worker/submissions"
                className="worker-btn-glass backdrop-blur-[8px] flex min-h-[44px] items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold text-[#102A43]"
              >
                View History
              </Link>
              <Link
                href="/worker"
                className="worker-btn-amber worker-btn-shimmer flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
              >
                <ArrowLeft
                  className="worker-arrow-left h-4 w-4"
                  aria-hidden="true"
                />
                <span>Back to My Tasks</span>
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
                className="worker-btn-amber worker-btn-shimmer inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
              >
                <ArrowLeft
                  className="worker-arrow-left h-4 w-4"
                  aria-hidden="true"
                />
                <span>Back to My Tasks</span>
              </Link>
            }
          />
        ) : (
          <>
            {/* Compact 3-Step Indicator */}
            <ol
              aria-label="Photo steps"
              className="grid grid-cols-3 gap-2 text-center text-xs font-semibold"
            >
              <li className="rounded-lg border border-verified/30 bg-[var(--status-verified-bg)] px-2 py-2 text-[var(--status-verified-ink)]">
                1. Task ✓
              </li>
              <li
                className={`rounded-lg border px-2 py-2 ${
                  locationStepDone
                    ? "border-verified/30 bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)]"
                    : locationChecked
                    ? "border-[#F4D685] bg-[#FEF7E0] text-[#78350F]"
                    : "border-[#D9E2EC] bg-white text-[#102A43]"
                }`}
              >
                2. Location{locationStepDone ? " ✓" : ""}
              </li>
              <li
                className={`rounded-lg border px-2 py-2 ${
                  photoStepDone
                    ? "border-verified/30 bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)]"
                    : "border-[#D9E2EC] bg-white text-[#52677D]"
                }`}
              >
                3. Photo{photoStepDone ? " ✓" : ""}
              </li>
            </ol>

            {/* Step 1 — What to photograph */}
            <section className="worker-card flex flex-col gap-2.5 p-4">
              {eligibleMilestones.length > 1 && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="capture-task-select"
                    className="shrink-0 text-xs font-semibold text-[#52677D]"
                  >
                    Task:
                  </label>
                  <select
                    id="capture-task-select"
                    value={selectedId}
                    onChange={(e) => {
                      stopCameraStream();
                      revokeCurrentPreview();
                      setCamera({ status: "idle" });
                      setPhotoCheckResult(null);
                      setPhotoCheckError(null);
                      resetPhotoCheckSucceeded();
                      resetUploadSucceeded();
                      setSelectedId(e.target.value);
                      setUploadError(null);
                      setAcknowledgeManualReview(false);
                    }}
                    className="h-11 min-w-0 flex-1 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] px-3 text-sm font-medium text-[#102A43] focus:border-[#102A43] focus:bg-white focus:outline-none"
                  >
                    {eligibleMilestones.map((m) => (
                      <option key={m.milestone_id} value={m.milestone_id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F766E]">
                  {selectedMilestone.project_name} · {selectedMilestone.site_name}
                </span>
                <Badge tone="warning" className="shrink-0 whitespace-nowrap">
                  <LocalDateTime
                    iso={selectedMilestone.due_at}
                    variant="shortDate"
                    prefix="Due "
                  />
                </Badge>
              </div>

              <h2 className="font-headline text-base font-bold leading-snug text-[#102A43]">
                {selectedMilestone.title}
              </h2>

              {selectedMilestone.status === "rejected" && safeRetakeNote && (
                <Alert tone="danger" title="Manager says">
                  {safeRetakeNote}
                </Alert>
              )}

              {safeTaskDescription && (
                <div className="rounded-lg border border-[#E6ECF2] bg-[#F5F7FA] px-3 py-2 text-sm text-[#334E68]">
                  <span className="font-semibold text-[#102A43]">
                    Show this in your photo:{" "}
                  </span>
                  <span>{safeTaskDescription}</span>
                </div>
              )}

              {aiEnabled && (
                <WorkerSubmissionGuidancePanel
                  key={selectedMilestone.milestone_id}
                  milestoneId={selectedMilestone.milestone_id}
                  initialGuidance={
                    guidanceByMilestone[selectedMilestone.milestone_id] ?? null
                  }
                  onGuidanceLoaded={(mId, data) =>
                    setGuidanceByMilestone((prev) => ({ ...prev, [mId]: data }))
                  }
                />
              )}
            </section>

            {/* Step 2 — Your location (compact strip so Camera stays visible above the fold) */}
            <section className="worker-card flex flex-col gap-2.5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#102A43]">
                      Your location
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${locationBadgeInfo.cls}`}
                    >
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {locationBadgeInfo.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#52677D]">
                    We use location to confirm you&apos;re at the site.
                  </p>
                </div>

                {gps.status === "idle" ? (
                  <button
                    type="button"
                    onClick={requestGps}
                    className="worker-btn-navy worker-btn-shimmer inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold cursor-pointer"
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    Share Location
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={requestGps}
                    aria-label="Try again"
                    className="worker-btn-glass backdrop-blur-[8px] inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#102A43] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Try again
                  </button>
                )}
              </div>

              {gps.status === "waiting" && (
                <p className="rounded-lg bg-[#EDF2F7] px-3 py-2 text-xs font-medium text-[#102A43]">
                  Checking location... Step outdoors for a stronger signal.
                </p>
              )}

              {gps.status === "denied" && (
                <Alert tone="danger" title="Turn on location">
                  <p>{gps.message}</p>
                  {gps.permanentlyDenied && (
                    <p className="mt-1 text-xs">
                      Open your browser lock icon or device Location settings,
                      allow access for this site, then tap Try again.
                    </p>
                  )}
                </Alert>
              )}

              {gps.status === "unavailable" && (
                <Alert tone="danger" title="Location is unavailable">
                  {gps.message}
                </Alert>
              )}

              {isLowAccuracy && gps.status === "locked" && (
                <Alert tone="warning" title="Weak signal">
                  Weak signal. Move outside and try again.
                </Alert>
              )}

              {isOutsideAdvisory && !isLowAccuracy && advisoryDistance !== null && (
                <Alert tone="warning" title="Away from site">
                  You appear to be {formatPlainDistance(advisoryDistance)} from{" "}
                  {selectedMilestone.site_name} (limit{" "}
                  {selectedMilestone.site_radius_meters} m). Move closer and tap
                  Try again.
                </Alert>
              )}

              <details className="text-xs text-[#334E68]">
                <summary className="worker-summary-btn cursor-pointer list-none gap-1.5 px-2 -mx-2 text-[#0F766E] hover:bg-[#E6F4F2]/70">
                  <span>Location details</span>
                  <ChevronDown
                    className="worker-chevron h-4 w-4"
                    aria-hidden="true"
                  />
                </summary>
                <div className="mt-1.5 grid grid-cols-2 gap-3 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3">
                  <div>
                    <span className="text-[#52677D]">Estimated Distance</span>
                    <p
                      className={`telemetry mt-0.5 text-sm font-semibold ${
                        isOutsideAdvisory ? "text-danger" : "text-[#102A43]"
                      }`}
                    >
                      {gps.status === "waiting"
                        ? "Checking..."
                        : advisoryDistance !== null
                        ? formatPlainDistance(advisoryDistance)
                        : "Location not captured"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#52677D]">Location accuracy</span>
                    <p className="telemetry mt-0.5 text-sm font-semibold text-[#102A43]">
                      {gps.status === "locked" ? `±${gps.accuracyMeters}m` : "—"}
                    </p>
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center justify-between gap-1 border-t border-[#D9E2EC] pt-2">
                    <span className="telemetry text-[#52677D]">
                      {gps.status === "locked"
                        ? formatCoordinates(gps.latitude, gps.longitude)
                        : "Location not captured yet"}
                    </span>
                    <span className="font-medium text-[#52677D]">
                      Checked again when you submit
                    </span>
                  </div>
                </div>
              </details>
            </section>

            {/* Step 3 — Take and send photo (camera prominent above fold) */}
            <section className="worker-card flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#102A43]">
                  Take and send photo
                </h3>
                {camera.status === "captured" && (
                  <button
                    type="button"
                    onClick={retakePhoto}
                    className="worker-btn-glass backdrop-blur-[8px] inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#0F766E] cursor-pointer"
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
                  <div className="relative overflow-hidden rounded-xl border border-[#D9E2EC] bg-[#102A43]">
                    <video
                      ref={attachVideoElement}
                      playsInline
                      muted
                      autoPlay
                      onLoadedMetadata={() => setCameraReady(true)}
                      onPlaying={() => setCameraReady(true)}
                      className="h-64 w-full object-cover sm:h-72"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <WorkerActionButton
                      tone="glass"
                      size="field"
                      onClick={() => {
                        stopCameraStream();
                        setCamera({ status: "idle" });
                      }}
                    >
                      Cancel
                    </WorkerActionButton>
                    <WorkerActionButton
                      tone="amber"
                      beam
                      shimmer
                      size="field"
                      disabled={!cameraReady}
                      onClick={captureFrameFromCamera}
                    >
                      <Camera className="h-5 w-5" aria-hidden="true" />
                      {cameraReady ? "Capture" : "Starting Camera..."}
                    </WorkerActionButton>
                  </div>
                </div>
              ) : camera.status === "captured" ? (
                <div className="space-y-2">
                  <div className="overflow-hidden rounded-xl border border-[#D9E2EC]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={camera.previewUrl}
                      alt="Preview of your captured photo"
                      className="h-56 w-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#334E68]">
                    <span className="telemetry">
                      {camera.width}×{camera.height}px ·{" "}
                      {Math.round(camera.blob.size / 1024)} KB JPEG
                    </span>
                    <span className="font-semibold text-[#0F766E]">
                      Photo ready to send
                    </span>
                  </div>
                  {aiEnabled && (
                    <WorkerPreSubmitPhotoCheckPanel
                      checking={photoChecking}
                      checkSucceeded={photoCheckSucceeded}
                      result={photoCheckResult}
                      errorMessage={photoCheckError}
                      onRunCheck={() => void handleRunPhotoCheck()}
                      onRetake={retakePhoto}
                    />
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#BCCCDC] bg-[#F5F7FA] px-4 py-5 text-center">
                  <Camera className="h-7 w-7 text-[#102A43]" aria-hidden="true" />
                  <p className="max-w-xs text-sm font-medium leading-relaxed text-[#334E68]">
                    Take a new photo. Gallery photos aren&apos;t allowed.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="worker-btn-amber worker-btn-beam worker-btn-shimmer inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-bold cursor-pointer"
                  >
                    <Camera className="h-5 w-5" aria-hidden="true" />
                    Open Camera
                  </button>
                </div>
              )}

              <label className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#102A43]">
                  Notes (Optional)
                </span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={workerNotes}
                  onChange={(e) => setWorkerNotes(e.target.value)}
                  placeholder="Add a short note about what is shown in the photo."
                  className="w-full rounded-xl border border-[#D9E2EC] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#627D98] focus:border-[#102A43] focus:outline-none"
                />
              </label>
            </section>

            {/* Upload Error Banner (keeps local photo safe for retry) */}
            {uploadError && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-xl border border-[#B42318] bg-[#FEECEB] p-4 text-sm text-[#8A1B12]"
              >
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold">Couldn&apos;t Send Photo</p>
                  <p>{uploadError}</p>
                </div>
              </div>
            )}

            {/* Confirmation Checkbox Directly Above Send Button */}
            {gpsHasWarningOrBlock && (
              <label className="worker-card flex min-h-[48px] cursor-pointer items-start gap-3 p-3.5 text-sm leading-relaxed text-[#102A43]">
                <input
                  type="checkbox"
                  checked={acknowledgeManualReview}
                  onChange={(e) => setAcknowledgeManualReview(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#94A3B8] accent-[#102A43]"
                />
                <span>
                  Send anyway. My manager will check the location.
                </span>
              </label>
            )}

            {/* Primary Submit Action */}
            <div className="space-y-2 pt-0.5">
              <WorkerActionButton
                tone="amber"
                beam={canSubmit}
                shimmer={canSubmit}
                size="field"
                fullWidth
                loading={uploading}
                loadingLabel="Sending photo..."
                succeeded={uploadSucceeded}
                successLabel="Sent!"
                disabled={!canSubmit}
                onClick={() => void handleSubmitEvidence()}
                className={
                  canSubmit
                    ? "min-h-[52px] text-base font-bold"
                    : "min-h-[52px] cursor-not-allowed !border-[#94A3B8] !bg-[#CBD5E1] !text-[#334E68] !opacity-100 !shadow-none text-base font-bold"
                }
              >
                <CloudUpload className="h-5 w-5" aria-hidden="true" />
                <span>
                  {uploadError ? "Try Sending Again" : "Send photo"}
                </span>
              </WorkerActionButton>
              {!canSubmit && submitHelperText && (
                <p className="text-center text-xs font-medium text-[#52677D]">
                  {submitHelperText}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </WorkerShell>
  );
}
