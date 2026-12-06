export type AccountRole = "member" | "admin";
export type ProjectRole = "manager" | "worker" | "client";
export type ProjectStatus = "active" | "completed" | "archived";
export type MilestoneStatus = "pending" | "submitted" | "approved" | "rejected";
export type LocationStatus =
  | "inside"
  | "borderline"
  | "outside"
  | "poor_accuracy"
  | "unavailable"
  | "manual_review";
export type DuplicateStatus = "none" | "exact_match" | "similar_match";
export type SystemVerificationStatus =
  | "pending"
  | "passed"
  | "failed"
  | "needs_review";
export type SubmissionReviewStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "superseded";
export type WeatherArchiveLagPolicy = "manual_review" | "provisional_forecast";
export type DuplicateCheckScope = "project" | "global";
export type PenaltyAssessmentStatus =
  | "disabled_unconfirmed"
  | "computed"
  | "manual_review_required"
  | "overridden";
export type NotificationDeliveryStatus =
  | "pending"
  | "sent"
  | "failed"
  | "skipped_demo";

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  account_role: AccountRole;
  created_at: string;
  updated_at: string;
}

export interface Project {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: ProjectStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ProjectPolicy {
  project_id: string;
  penalty_enforcement_enabled: boolean;
  penalty_currency: string | null;
  penalty_rate_per_day: number | null;
  penalty_max_cap: number | null;
  penalty_binding: boolean;
  rain_weather_variable: "precipitation_sum" | "rain_sum" | null;
  rain_threshold_mm: number | null;
  weather_archive_lag_policy: WeatherArchiveLagPolicy;
  deadline_day_mode: "calendar_days" | "working_days" | null;
  grace_period_hours: number | null;
  resubmission_clock_policy:
    | "first_submission"
    | "final_approved_submission"
    | null;
  max_resubmissions: number | null;
  max_photos_per_submission: number;
  default_site_radius_meters: number | null;
  max_acceptable_gps_accuracy_meters: number | null;
  gps_borderline_band_meters: number | null;
  duplicate_check_scope: DuplicateCheckScope;
  phash_hamming_threshold: number | null;
  allow_manager_self_approval: boolean;
  client_can_view_gps: boolean;
  client_can_view_duplicate_flags: boolean;
  client_can_view_penalties: boolean;
  client_can_comment: boolean;
  retention_days: number | null;
}

export interface Site {
  id: string;
  project_id: string;
  name: string;
  address: string | null;
  notes: string | null;
  latitude: number;
  longitude: number;
  radius_meters: number;
  timezone: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  site_id: string;
  title: string;
  description: string | null;
  due_at: string;
  status: MilestoneStatus;
  submission_count: number;
  approved_submission_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Submission {
  id: string;
  project_id: string;
  milestone_id: string;
  worker_id: string;
  attempt_number: number;
  storage_path: string;
  mime_type: "image/jpeg" | "image/png" | "image/webp";
  file_size_bytes: number;
  image_width: number;
  image_height: number;
  captured_at: string | null;
  received_at: string;
  gps_accuracy_meters: number | null;
  distance_from_site_meters: number | null;
  location_status: LocationStatus;
  sha256: string;
  phash: string | null;
  phash_version: string;
  duplicate_status: DuplicateStatus;
  duplicate_match_submission_id: string | null;
  duplicate_hamming_distance: number | null;
  review_status: SubmissionReviewStatus;
  worker_notes: string | null;
  created_at: string;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  replayed?: boolean;
}

export interface ApiError {
  ok: false;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
