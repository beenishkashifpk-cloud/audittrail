export type DeadlineStatus = "overdue" | "due_soon" | "upcoming";

export const DUE_SOON_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Classifies a milestone's deadline strictly from its due date vs. current time.
 * Deliberately excludes evidence-review statuses (e.g., rejected, submitted) so
 * review states are never mixed with deadline warnings.
 */
export function classifyMilestoneDeadline(
  dueAt: string,
  nowMs: number
): DeadlineStatus | null {
  const dueMs = new Date(dueAt).getTime();
  if (!Number.isFinite(dueMs)) return null;
  if (dueMs < nowMs) return "overdue";
  if (dueMs <= nowMs + DUE_SOON_WINDOW_MS) return "due_soon";
  return "upcoming";
}

export function formatDeadlineStatusLabel(status: DeadlineStatus): string {
  switch (status) {
    case "overdue":
      return "Overdue";
    case "due_soon":
      return "Due Soon";
    case "upcoming":
      return "Upcoming";
  }
}

export interface DashboardActivityFormatInput {
  actorName: string;
  isCurrentUser: boolean;
  milestoneTitle: string;
  oldStatus: string | null;
  newStatus: string;
}

/**
 * Converts milestone status history entries into plain, customer-friendly sentences
 * while preserving the real actor, action, and milestone data.
 */
export function formatDashboardActivityMessage(
  input: DashboardActivityFormatInput
): string {
  const actor = input.isCurrentUser
    ? "You"
    : input.actorName.trim() || "Team member";
  const title = input.milestoneTitle.trim() || "a milestone";

  switch (input.newStatus) {
    case "approved":
      return `${actor} approved ${title}.`;
    case "rejected":
      return `${actor} rejected ${title}.`;
    case "submitted":
      return `${actor} submitted new evidence for ${title}.`;
    case "pending":
      return input.oldStatus === null
        ? `${actor} added ${title}.`
        : `${actor} updated ${title}.`;
    default:
      return `${actor} updated ${title}.`;
  }
}
