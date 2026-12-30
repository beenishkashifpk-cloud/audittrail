"use client";

import * as React from "react";

export type FormattedDateVariant = "shortDate" | "date" | "dateTime";

const subscribe = () => () => {};
const getClientReady = () => true;
const getServerReady = () => false;

function formatIsoDate(
  iso: string,
  variant: FormattedDateVariant,
  timeZone?: string
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const tzOption = timeZone ? { timeZone } : {};
  if (variant === "shortDate") {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "2-digit",
      ...tzOption,
    }).format(date);
  }
  if (variant === "date") {
    return new Intl.DateTimeFormat("en-US", {
      month: "numeric",
      day: "numeric",
      year: "numeric",
      ...tzOption,
    }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    ...tzOption,
  }).format(date);
}

/**
 * Hydration-safe date/time display.
 * Renders deterministically in UTC (or an explicit IANA timezone) during SSR
 * and initial hydration, then transitions to the viewer's local timezone via
 * useSyncExternalStore — preventing React #418 without suppressHydrationWarning.
 */
export function LocalDateTime({
  iso,
  variant = "dateTime",
  timeZone,
  prefix,
  className,
}: {
  iso: string;
  variant?: FormattedDateVariant;
  timeZone?: string;
  prefix?: string;
  className?: string;
}) {
  const isClient = React.useSyncExternalStore(
    subscribe,
    getClientReady,
    getServerReady
  );
  const effectiveTz = timeZone ?? (isClient ? undefined : "UTC");
  const formatted = formatIsoDate(iso, variant, effectiveTz);
  const text = prefix ? `${prefix}${formatted}` : formatted;

  return <span className={className}>{text}</span>;
}
