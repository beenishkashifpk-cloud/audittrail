import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  tone?: "default" | "verified" | "warning" | "danger";
  className?: string;
}

const iconToneClasses = {
  default: "bg-subtle text-ink",
  verified: "bg-[var(--status-verified-bg)] text-[var(--status-verified)]",
  warning: "bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
  danger: "bg-[var(--status-danger-bg)] text-[var(--status-danger)]",
};

export function MetricCard({
  label,
  value,
  subtext,
  icon,
  tone = "default",
  className,
}: MetricCardProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-elevated)]",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
          {label}
        </p>
        {icon && (
          <span
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
              iconToneClasses[tone]
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </div>
      <p className="telemetry mt-2.5 text-2xl font-bold tracking-tight text-ink">
        {value}
      </p>
      {subtext && <p className="mt-1 text-xs text-ink-secondary">{subtext}</p>}
    </div>
  );
}

export interface ProgressBarProps {
  label: string;
  value: number;
  max?: number;
  showPercent?: boolean;
  tone?: "brand" | "verified" | "accent" | "danger";
  className?: string;
}

const barToneClasses = {
  brand: "bg-brand",
  verified: "bg-verified",
  accent: "bg-accent",
  danger: "bg-danger",
};

export function ProgressBar({
  label,
  value,
  max = 100,
  showPercent = true,
  tone = "verified",
  className,
}: ProgressBarProps) {
  const safeMax = max <= 0 ? 100 : max;
  const clamped = Math.max(0, Math.min(value, safeMax));
  const percent = Math.round((clamped / safeMax) * 100);

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-ink-secondary">{label}</span>
        {showPercent && (
          <span className="telemetry font-semibold text-ink">{percent}%</span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        className="h-2 w-full overflow-hidden rounded-full bg-subtle"
      >
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            barToneClasses[tone]
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
