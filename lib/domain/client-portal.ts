import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  ProjectStatus,
} from "./types";

export interface ClientProjectProgressSummary {
  totalMilestones: number;
  completedMilestones: number;
  pendingMilestones: number;
  progressPercent: number;
}

/**
 * Explicit, audit-consistent milestone completion formula for the Client Portal:
 * ONLY milestones in `"approved"` status (verified & approved by an authorized Manager)
 * count toward completedMilestones and progressPercent.
 * Pending, submitted (awaiting review), and rejected milestones remain strictly in
 * `pendingMilestones` so unapproved work never inflates client completion metrics.
 */
export function calculateClientProjectProgress(
  milestoneStatuses: ReadonlyArray<MilestoneStatus>
): ClientProjectProgressSummary {
  const totalMilestones = milestoneStatuses.length;
  const completedMilestones = milestoneStatuses.filter(
    (status) => status === "approved"
  ).length;
  const pendingMilestones = totalMilestones - completedMilestones;
  const progressPercent =
    totalMilestones > 0
      ? Math.round((completedMilestones / totalMilestones) * 100)
      : 0;

  return {
    totalMilestones,
    completedMilestones,
    pendingMilestones,
    progressPercent,
  };
}

export type ClientSanitizedMilestoneStatus = "approved" | "pending";

/**
 * Maps internal workflow states (`pending`, `submitted`, `rejected`) to a single
 * non-internal Client-safe `"pending"` state so internal rejections never leak.
 */
export function toClientMilestoneStatus(
  status: MilestoneStatus
): ClientSanitizedMilestoneStatus {
  return status === "approved" ? "approved" : "pending";
}

export interface ClientSiteSummary {
  id: string;
  projectId: string;
  name: string;
  address: string | null;
  timezone: string;
}

export interface ClientMilestoneTimelineItem {
  id: string;
  projectId: string;
  projectName: string;
  siteId: string;
  siteName: string;
  title: string;
  dueAt: string;
  status: ClientSanitizedMilestoneStatus;
  approvedAt: string | null;
  approvedSubmissionId: string | null;
}

export interface ClientApprovedEvidenceItem {
  submissionId: string;
  projectId: string;
  projectName: string;
  projectCode: string | null;
  milestoneId: string;
  milestoneTitle: string;
  milestoneDueAt: string;
  siteId: string;
  siteName: string;
  siteTimezone: string;
  mimeType: string;
  imageWidth: number;
  imageHeight: number;
  receivedAt: string;
  approvedAt: string | null;
  signedImageUrl: string | null;
  signedUrlExpiresInSeconds: number;
  /** Policy-gated: always null unless project_policies.client_can_view_gps = TRUE */
  locationStatus: LocationStatus | null;
  /** Policy-gated: always null unless project_policies.client_can_view_gps = TRUE */
  distanceFromSiteMeters: number | null;
  /** Policy-gated: always null unless project_policies.client_can_view_duplicate_flags = TRUE */
  duplicateStatus: DuplicateStatus | null;
}

export interface ClientApprovedEvidenceDetail extends ClientApprovedEvidenceItem {
  projectStatus: ProjectStatus;
  milestoneDescription: string | null;
  siteAddress: string | null;
  signedUrlError: string | null;
}

export interface ClientActivityEntry {
  id: string;
  projectId: string;
  projectName: string;
  siteName: string;
  milestoneTitle: string;
  submissionId: string;
  approvedAt: string;
}

export interface ClientProjectCard {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  status: ProjectStatus;
  siteCount: number;
  sites: ClientSiteSummary[];
  progress: ClientProjectProgressSummary;
  approvedEvidenceCount: number;
  latestApprovedAt: string | null;
  nextMilestoneDueAt: string | null;
  penaltiesVisible: boolean;
  recordedPenaltiesCount: number;
}

export interface ClientPortalOverview {
  projects: ClientProjectCard[];
  selectedProjectId: string | null;
  milestones: ClientMilestoneTimelineItem[];
  approvedEvidence: ClientApprovedEvidenceItem[];
  recentActivity: ClientActivityEntry[];
  aggregate: {
    assignedProjects: number;
    totalMilestones: number;
    completedMilestones: number;
    pendingMilestones: number;
    approvedEvidenceCount: number;
    overallProgressPercent: number;
  };
}
