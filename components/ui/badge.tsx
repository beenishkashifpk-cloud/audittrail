import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  MapPinOff,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type {
  DuplicateStatus,
  LocationStatus,
  MilestoneStatus,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";

export type BadgeTone = "neutral" | "verified" | "warning" | "danger" | "info";

const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-subtle text-ink-secondary border-border-strong",
  verified:
    "bg-[var(--status-verified-bg)] text-[var(--status-verified)] border-[var(--status-verified-border)]",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning-border)]",
  danger:
    "bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[var(--status-danger-border)]",
  info: "bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info-border)]",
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
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        toneClasses[tone],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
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
        <Badge tone="info">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Pending Review
        </Badge>
      );
    case "rejected":
      return (
        <Badge tone="danger">
          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          Rejected
        </Badge>
      );
    case "pending":
    default:
      return (
        <Badge tone="neutral">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Awaiting Evidence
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
          Inside Geofence
        </Badge>
      );
    case "borderline":
      return (
        <Badge tone="warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Borderline GPS
        </Badge>
      );
    case "poor_accuracy":
      return (
        <Badge tone="warning">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Low GPS Accuracy
        </Badge>
      );
    case "outside":
      return (
        <Badge tone="danger">
          <MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />
          Outside Radius
        </Badge>
      );
    case "unavailable":
    case "manual_review":
    default:
      return (
        <Badge tone="warning">
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          GPS Manual Review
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
          Exact File Match Flag
        </Badge>
      );
    case "similar_match":
      return (
        <Badge tone="warning">
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Visual Similarity Flag
        </Badge>
      );
    case "none":
    default:
      return (
        <Badge tone="verified">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          No Reuse Flag
        </Badge>
      );
  }
}
