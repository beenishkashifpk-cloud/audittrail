import crypto from "node:crypto";
import { z } from "zod";
import { apiError, apiSafeDatabaseError, apiSuccess } from "@/lib/api/response";
import { classifyGeofenceSignal } from "@/lib/domain/geofence";
import {
  evaluateDuplicateSignals,
  hammingToSimilarityPercent,
} from "@/lib/domain/phash";
import {
  canSubmitForMilestone,
  deriveSystemVerificationStatus,
} from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
} from "@/lib/domain/types";
import {
  getAuthenticatedContext,
  getUserProjectMemberships,
} from "@/lib/server/auth";
import {
  ImageValidationError,
  validateUploadedImageBytes,
} from "@/lib/server/image-validation";
import { computeImagePhash } from "@/lib/server/phash";
import { dispatchSubmissionNotifications } from "@/lib/server/notifications";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

function parseOptionalNumber(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : NaN;
}

export async function GET() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const memberships = await getUserProjectMemberships(ctx.userId);
  if (!memberships.some((m) => m.role === "worker")) {
    return apiError(
      "FORBIDDEN",
      "Only assigned Field Workers can view worker submission history.",
      403
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("submissions")
    .select(
      "id, project_id, milestone_id, attempt_number, received_at, captured_at, distance_from_site_meters, gps_accuracy_meters, location_status, duplicate_status, review_status, sha256, worker_notes"
    )
    .eq("worker_id", ctx.userId)
    .order("received_at", { ascending: false })
    .limit(50);

  if (error) {
    return apiSafeDatabaseError(
      "QUERY_FAILED",
      error,
      "Unable to load your submission history right now.",
      500
    );
  }

  const enriched = (data ?? []).map((row) => ({
    ...row,
    systemVerificationStatus: deriveSystemVerificationStatus({
      locationStatus: row.location_status as LocationStatus,
      duplicateStatus: row.duplicate_status as DuplicateStatus,
    }),
  }));

  return apiSuccess(enriched);
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  // Sliding-window server-side rate limit: 20 evidence uploads / 10 minutes per worker (fail closed)
  const rate = await checkRateLimit({
    actorKey: ctx.userId,
    endpoint: "POST:/api/worker/submissions",
    limit: 20,
    windowSeconds: 600,
    failClosed: true,
  });
  if (!rate.allowed) {
    return rate.unavailable
      ? apiError(
          "RATE_LIMIT_UNAVAILABLE",
          "Upload check is temporarily unavailable. Please try again in a moment.",
          503
        )
      : apiError(
          "RATE_LIMITED",
          "Too many upload attempts. Wait a few minutes before retrying.",
          429
        );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError("INVALID_FORM_DATA", "Expected multipart/form-data payload.", 400);
  }

  const milestoneIdRaw = formData.get("milestoneId");
  const idempotencyKeyRaw = formData.get("idempotencyKey");
  const fileEntry = formData.get("file");
  const capturedAtRaw = formData.get("capturedAt");
  const workerNotesRaw = formData.get("workerNotes");

  if (typeof milestoneIdRaw !== "string" || !uuidSchema.safeParse(milestoneIdRaw).success) {
    return apiError("INVALID_MILESTONE_ID", "A valid milestoneId is required.", 400);
  }

  if (
    typeof idempotencyKeyRaw !== "string" ||
    idempotencyKeyRaw.trim().length < 8 ||
    idempotencyKeyRaw.trim().length > 128
  ) {
    return apiError(
      "INVALID_IDEMPOTENCY_KEY",
      "A valid idempotency key (8–128 chars) is required for safe retries.",
      400
    );
  }
  const idempotencyKey = idempotencyKeyRaw.trim();

  if (!(fileEntry instanceof File)) {
    return apiError("FILE_REQUIRED", "A live-captured evidence photo is required.", 400);
  }

  // Parse raw client GPS signals (NEVER trust client-calculated distance or pass/fail!)
  const latitude = parseOptionalNumber(formData.get("latitude"));
  const longitude = parseOptionalNumber(formData.get("longitude"));
  const gpsAccuracyMeters = parseOptionalNumber(formData.get("gpsAccuracyMeters"));

  if (
    (latitude !== null && (Number.isNaN(latitude) || latitude < -90 || latitude > 90)) ||
    (longitude !== null && (Number.isNaN(longitude) || longitude < -180 || longitude > 180)) ||
    (latitude !== null) !== (longitude !== null)
  ) {
    return apiError("INVALID_GPS", "Provide valid latitude (-90..90) and longitude (-180..180).", 400);
  }

  if (gpsAccuracyMeters !== null && (Number.isNaN(gpsAccuracyMeters) || gpsAccuracyMeters < 0)) {
    return apiError("INVALID_GPS_ACCURACY", "GPS accuracy must be a non-negative number.", 400);
  }

  let capturedAtIso: string | null = null;
  if (typeof capturedAtRaw === "string" && capturedAtRaw.trim() !== "") {
    const parsedDate = new Date(capturedAtRaw);
    if (Number.isNaN(parsedDate.getTime())) {
      return apiError("INVALID_TIMESTAMP", "Invalid capturedAt timestamp.", 400);
    }
    capturedAtIso = parsedDate.toISOString();
  }

  const workerNotes =
    typeof workerNotesRaw === "string" ? workerNotesRaw.trim().slice(0, 1000) : "";

  // Validate actual image bytes, decoded dimensions, size cap, and raw-byte SHA-256
  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  let validatedImage;
  try {
    validatedImage = validateUploadedImageBytes(bytes);
  } catch (err) {
    if (err instanceof ImageValidationError) {
      return apiError(err.code, err.message, 400);
    }
    return apiError("IMAGE_VALIDATION_FAILED", "Failed to validate uploaded photo.", 400);
  }

  // Decode image via sharp & compute canonical 64-bit DCT perceptual hash (dct64-v1)
  let computedPhash;
  try {
    computedPhash = await computeImagePhash(bytes);
  } catch {
    return apiError(
      "IMAGE_DECODE_FAILED",
      "Uploaded image could not be decoded safely. Capture a fresh live photo and retry.",
      400
    );
  }

  // Deterministic request hash for idempotency conflict detection
  const requestHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        milestoneId: milestoneIdRaw,
        sha256: validatedImage.sha256,
        latitude,
        longitude,
        gpsAccuracyMeters,
        workerNotes,
      })
    )
    .digest("hex");

  const admin = createAdminSupabaseClient();

  // Fast pre-check on idempotency key BEFORE writing any object to Supabase Storage
  const { data: existingIdem } = await admin
    .from("idempotency_keys")
    .select("request_hash, response_status, response_body")
    .eq("actor_id", ctx.userId)
    .eq("operation", `submit_evidence:${milestoneIdRaw}`)
    .eq("key", idempotencyKey)
    .maybeSingle();

  if (existingIdem) {
    if (existingIdem.request_hash === requestHash) {
      const stored = (existingIdem.response_body ?? {}) as Record<string, unknown>;
      const replayedLocationStatus = (stored.location_status ?? "unavailable") as LocationStatus;
      const replayedDupStatus = (stored.duplicate_status ?? "none") as DuplicateStatus;
      const replayedHamming =
        stored.duplicate_hamming_distance !== null &&
        stored.duplicate_hamming_distance !== undefined
          ? Number(stored.duplicate_hamming_distance)
          : null;
      const replayedThresholdConfigured = Boolean(stored.phash_threshold_configured);
      const replayedExplanation =
        replayedDupStatus === "exact_match"
          ? "This exact photo matches an earlier submission. Please submit a newly captured site photograph."
          : replayedDupStatus === "similar_match" && replayedHamming !== null
          ? `Similar photo flagged (${hammingToSimilarityPercent(replayedHamming)}% visual match). Requires human Manager review—not an automatic fraud determination.`
          : replayedThresholdConfigured
          ? "No exact duplicate or visually similar photo detected within your project."
          : "No exact duplicate photo found. Similar-photo alerts will activate once a sensitivity threshold is confirmed in project settings.";

      const replayedData = {
        ...stored,
        site_radius_meters:
          typeof stored.site_radius_meters === "number" ? stored.site_radius_meters : 0,
        geofence_explanation:
          typeof stored.geofence_explanation === "string"
            ? stored.geofence_explanation
            : "Idempotent replay returned the original server-verified receipt.",
        phash_hex:
          typeof stored.phash_hex === "string" ? stored.phash_hex : computedPhash.phashHex,
        duplicate_similarity_percent:
          replayedHamming !== null ? hammingToSimilarityPercent(replayedHamming) : null,
        duplicate_explanation:
          typeof stored.duplicate_explanation === "string"
            ? stored.duplicate_explanation
            : replayedExplanation,
        system_verification_status: deriveSystemVerificationStatus({
          locationStatus: replayedLocationStatus,
          duplicateStatus: replayedDupStatus,
        }),
      };

      return apiSuccess(replayedData, existingIdem.response_status ?? 201, {
        replayed: true,
      });
    }
    return apiError(
      "IDEMPOTENCY_CONFLICT",
      "Idempotency key already used with a different submission payload.",
      409
    );
  }

  // Verify worker assignment & milestone eligibility BEFORE uploading to Storage
  const [assignmentRes, milestoneRes] = await Promise.all([
    admin
      .from("milestone_assignments")
      .select("id")
      .eq("milestone_id", milestoneIdRaw)
      .eq("worker_id", ctx.userId)
      .eq("status", "active")
      .maybeSingle(),
    admin
      .from("milestones")
      .select("id, project_id, site_id, status, submission_count")
      .eq("id", milestoneIdRaw)
      .maybeSingle(),
  ]);

  if (!milestoneRes.data) {
    return apiError("MILESTONE_NOT_FOUND", "Milestone not found.", 404);
  }

  if (!assignmentRes.data) {
    return apiError(
      "FORBIDDEN",
      "You are not actively assigned to submit evidence for this milestone.",
      403
    );
  }

  const { data: policy } = await admin
    .from("project_policies")
    .select(
      "max_acceptable_gps_accuracy_meters, gps_borderline_band_meters, max_resubmissions, phash_hamming_threshold"
    )
    .eq("project_id", milestoneRes.data.project_id)
    .maybeSingle();

  const eligibility = canSubmitForMilestone({
    status: milestoneRes.data.status as MilestoneStatus,
    submissionCount: milestoneRes.data.submission_count,
    maxResubmissions: policy?.max_resubmissions ?? null,
  });

  if (!eligibility.allowed) {
    return apiError(
      "MILESTONE_NOT_ACCEPTING_SUBMISSIONS",
      eligibility.reason ?? "Milestone cannot currently accept evidence.",
      409
    );
  }

  // Authoritative server-side PostGIS distance check (never trusts browser distance!)
  let distanceMeters: number | null = null;
  let siteRadiusMeters = 0;

  if (latitude !== null && longitude !== null) {
    const { data: distRows, error: distErr } = await admin.rpc(
      "compute_site_distance_meters",
      {
        p_site_id: milestoneRes.data.site_id,
        p_longitude: longitude,
        p_latitude: latitude,
      }
    );
    if (distErr) {
      return apiSafeDatabaseError(
        "GEOFENCE_CHECK_FAILED",
        distErr,
        "Unable to verify site boundary distance right now.",
        500
      );
    }
    const row = Array.isArray(distRows) ? distRows[0] : distRows;
    if (!row) {
      return apiError("SITE_NOT_FOUND", "Associated site could not be loaded.", 404);
    }
    distanceMeters = Number(row.distance_meters);
    siteRadiusMeters = Number(row.radius_meters);
  } else {
    const { data: siteRow } = await admin
      .from("sites")
      .select("radius_meters")
      .eq("id", milestoneRes.data.site_id)
      .maybeSingle();
    siteRadiusMeters = siteRow ? Number(siteRow.radius_meters) : 0;
  }

  const geofence = classifyGeofenceSignal({
    distanceMeters,
    siteRadiusMeters,
    gpsAccuracyMeters,
    maxAcceptableGpsAccuracyMeters:
      policy?.max_acceptable_gps_accuracy_meters !== null &&
      policy?.max_acceptable_gps_accuracy_meters !== undefined
        ? Number(policy.max_acceptable_gps_accuracy_meters)
        : null,
    gpsBorderlineBandMeters:
      policy?.gps_borderline_band_meters !== null &&
      policy?.gps_borderline_band_meters !== undefined
        ? Number(policy.gps_borderline_band_meters)
        : null,
  });

  // Upload validated bytes to private Supabase Storage bucket under random UUID object path
  const storagePath = `${milestoneRes.data.project_id}/${milestoneIdRaw}/${crypto.randomUUID()}.${validatedImage.extension}`;

  const { error: uploadErr } = await admin.storage
    .from("evidence")
    .upload(storagePath, bytes, {
      contentType: validatedImage.mimeType,
      upsert: false,
    });

  if (uploadErr) {
    return apiSafeDatabaseError(
      "STORAGE_UPLOAD_FAILED",
      uploadErr,
      "Unable to store your photo right now. Your captured image is preserved—please retry.",
      502
    );
  }

  // Persist atomically inside PostgreSQL (FOR UPDATE lock + history + idempotency).
  // ORPHAN CLEANUP: Remove Storage object if DB write fails or returns non-OK!
  const cleanupOrphanObject = async () => {
    try {
      await admin.storage.from("evidence").remove([storagePath]);
    } catch (cleanupErr) {
      console.error("[orphan-cleanup] failed to remove storage object:", storagePath, cleanupErr);
    }
  };

  try {
    const { data: rpcResult, error: rpcErr } = await admin.rpc(
      "create_submission_atomic",
      {
        p_worker_id: ctx.userId,
        p_milestone_id: milestoneIdRaw,
        p_storage_path: storagePath,
        p_mime_type: validatedImage.mimeType,
        p_file_size_bytes: validatedImage.fileSizeBytes,
        p_image_width: validatedImage.width,
        p_image_height: validatedImage.height,
        p_captured_at: capturedAtIso,
        p_longitude: longitude,
        p_latitude: latitude,
        p_gps_accuracy_meters: gpsAccuracyMeters,
        p_distance_from_site_meters: distanceMeters,
        p_location_status: geofence.locationStatus,
        p_sha256: validatedImage.sha256,
        p_phash: computedPhash.phashDecimalString,
        p_duplicate_status: "none",
        p_duplicate_match_submission_id: null,
        p_duplicate_hamming_distance: null,
        p_worker_notes: workerNotes,
        p_idempotency_key: idempotencyKey,
        p_request_hash: requestHash,
      }
    );

    if (rpcErr) {
      await cleanupOrphanObject();
      return apiSafeDatabaseError(
        "SUBMISSION_SAVE_FAILED",
        rpcErr,
        "Unable to save your submission right now. Please retry.",
        500
      );
    }

    if (!rpcResult?.ok) {
      await cleanupOrphanObject();
      return apiError(
        rpcResult?.code ?? "SUBMISSION_SAVE_FAILED",
        rpcResult?.message ?? "Failed to persist submission.",
        rpcResult?.status ?? 500
      );
    }

    // If an idempotent race replayed an earlier submission, remove the newly uploaded duplicate file
    if (rpcResult.replayed) {
      await cleanupOrphanObject();
    }

    const savedDupStatus = (rpcResult.data.duplicate_status ?? "none") as DuplicateStatus;
    const savedHamming =
      rpcResult.data.duplicate_hamming_distance !== null &&
      rpcResult.data.duplicate_hamming_distance !== undefined
        ? Number(rpcResult.data.duplicate_hamming_distance)
        : null;
    const configuredThreshold =
      policy?.phash_hamming_threshold !== null &&
      policy?.phash_hamming_threshold !== undefined
        ? Number(policy.phash_hamming_threshold)
        : null;

    const dupSummary = evaluateDuplicateSignals({
      exactMatchSubmissionId:
        savedDupStatus === "exact_match"
          ? (rpcResult.data.duplicate_match_submission_id as string | null)
          : null,
      closestSimilarSubmissionId:
        savedDupStatus === "similar_match"
          ? (rpcResult.data.duplicate_match_submission_id as string | null)
          : null,
      closestHammingDistance: savedHamming,
      configuredPhashThreshold: configuredThreshold,
    });

    const receiptData = {
      ...rpcResult.data,
      site_radius_meters: siteRadiusMeters,
      geofence_explanation: geofence.explanation,
      phash_hex: computedPhash.phashHex,
      duplicate_similarity_percent:
        savedHamming !== null ? hammingToSimilarityPercent(savedHamming) : null,
      duplicate_explanation: dupSummary.explanation,
      system_verification_status: deriveSystemVerificationStatus({
        locationStatus: rpcResult.data.location_status as LocationStatus,
        duplicateStatus: savedDupStatus,
      }),
    };

    if (!rpcResult.replayed && rpcResult.data?.submission_id) {
      await dispatchSubmissionNotifications({
        projectId: milestoneRes.data.project_id,
        milestoneId: milestoneIdRaw,
        submissionId: String(rpcResult.data.submission_id),
        workerUserId: ctx.userId,
      });
    }

    return apiSuccess(receiptData, rpcResult.status ?? 201, {
      replayed: Boolean(rpcResult.replayed),
    });
  } catch (err) {
    await cleanupOrphanObject();
    return apiSafeDatabaseError(
      "SUBMISSION_ERROR",
      err,
      "Unexpected error saving evidence. Please retry.",
      500
    );
  }
}
