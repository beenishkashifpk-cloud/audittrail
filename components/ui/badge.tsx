import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  MapPinOff,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";

export type BadgeTone = "neutral" | "verified" | "warning" | "danger" | "info";

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-subtle text-ink-secondary border-border",
  verified:
    "bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)] border-[var(--status-verified-border)]",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)] border-[var(--status-warning-border)]",
  danger:
    "bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)] border-[var(--status-danger-border)]",
  info: "bg-[var(--status-info-bg)] text-[var(--status-info-ink)] border-[var(--status-info-border)]",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({
  tone = "neutral",
  className,
  children,
  ...props
}: BadgeProps) {
  const hasDisplayOverride = Boolean(
    className &&
      /\b(hidden|flex|inline-flex|block|inline-block|grid)\b/.test(className)
  );
  return (
    <span
      className={cn(
        !hasDisplayOverride && "inline-flex",
        "max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs leading-snug font-semibold sm:whitespace-nowrap [&>svg]:shrink-0",
        toneClasses[tone],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/**
 * Automated system verification badge — strictly separate from human Manager Review!
 */
export function SystemVerificationPill({
  status,
  detail,
}: {
  status: SystemVerificationStatus;
  detail?: string;
}) {
  const suffix = detail ? ` · ${detail}` : "";
  switch (status) {
    case "passed":
      return (
        <Badge tone="verified">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Passed{suffix}
        </Badge>
      );
    case "failed":
      return (
        <Badge tone="danger">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Failed{suffix}
        </Badge>
      );
    case "needs_review":
      return (
        <Badge tone="warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Needs check{suffix}
        </Badge>
      );
    case "pending":
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Pending{suffix}
        </Badge>
      );
  }
}

export function MilestoneStatusPill({ status }: { status: MilestoneStatus }) {
  switch (status) {
    case "approved":
      return (
        <Badge tone="verified">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Approved
        </Badge>
      );
    case "submitted":
      return (
        <Badge tone="warning">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Waiting for approval
        </Badge>
      );
    case "rejected":
      return (
        <Badge tone="danger">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Needs retake
        </Badge>
      );
    case "pending":
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          To do
        </Badge>
      );
  }
}

export function LocationStatusPill({ status }: { status: LocationStatus }) {
  switch (status) {
    case "inside":
      return (
        <Badge tone="verified">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          At site
        </Badge>
      );
    case "borderline":
      return (
        <Badge tone="warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Near site edge
        </Badge>
      );
    case "poor_accuracy":
      return (
        <Badge tone="warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Weak location signal
        </Badge>
      );
    case "outside":
      return (
        <Badge tone="danger">
          <MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />
          Away from site
        </Badge>
      );
    case "unavailable":
    case "manual_review":
    default:
      return (
        <Badge tone="warning">
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          Location needs checking
        </Badge>
      );
  }
}

export function DuplicateStatusPill({ status }: { status: DuplicateStatus }) {
  switch (status) {
    case "exact_match":
      return (
        <Badge tone="danger">
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Same photo used before
        </Badge>
      );
    case "similar_match":
      return (
        <Badge tone="warning">
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Looks like an earlier photo
        </Badge>
      );
    case "none":
    default:
      return (
        <Badge tone="verified">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          No repeat found
        </Badge>
      );
  }
}

/**
 * Human Manager Review status for an individual submission attempt — strictly
 * separate from automated SystemVerificationPill!
 */
export function SubmissionReviewStatusPill({
  status,
}: {
  status: SubmissionReviewStatus;
}) {
  switch (status) {
    case "approved":
      return (
        <Badge tone="verified">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Approved
        </Badge>
      );
    case "rejected":
      return (
        <Badge tone="danger">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Needs retake
        </Badge>
      );
    case "superseded":
      return (
        <Badge tone="neutral">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Older photo
        </Badge>
      );
    case "pending_review":
    default:
      return (
        <Badge tone="warning">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Waiting for approval
        </Badge>
      );
  }
}
