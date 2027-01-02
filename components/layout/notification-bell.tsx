"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Check, RefreshCw } from "lucide-react";
import { LocalDateTime } from "@/components/ui/formatted-date";
import {
  formatCustomerNotificationBody,
  formatCustomerNotificationSubject,
} from "@/lib/domain/display-text";
import { cn } from "@/lib/utils/cn";

interface InAppNotificationItem {
  id: string;
  event_type: string;
  subject: string;
  delivery_status: string;
  read_at: string | null;
  created_at: string;
  payload?: {
    summaryText?: string;
    actionPath?: string;
  } | null;
}

export function NotificationBell({
  tone = "light",
}: {
  tone?: "light" | "dark";
}) {
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [items, setItems] = React.useState<InAppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const loadNotifications = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setError(json?.message ?? "Could not refresh alerts.");
        return;
      }
      setItems(json.data.items ?? []);
      setUnreadCount(Number(json.data.unreadCount ?? 0));
    } catch {
      setError("Could not refresh alerts.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const preloadNotifications = async () => {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok || !active) return;
        const json = await res.json().catch(() => null);
        if (active && json?.ok && json.data) {
          setItems(json.data.items ?? []);
          setUnreadCount(Number(json.data.unreadCount ?? 0));
        }
      } catch {
        // Ignore silent background bell preload failures
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(() => {
        if (active) void preloadNotifications();
      }, { timeout: 1500 });
    } else {
      timerId = setTimeout(() => {
        if (active) void preloadNotifications();
      }, 150);
    }

    return () => {
      active = false;
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function markRead(notificationId: string) {
    setError(null);
    try {
      const res = await fetch(`/api/notifications/${notificationId}/read`, {
        method: "PATCH",
      });
      if (!res.ok) {
        setError("Could not mark alert as read.");
        return;
      }
      setItems((prev) =>
        prev.map((item) =>
          item.id === notificationId
            ? { ...item, read_at: new Date().toISOString() }
            : item
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      setError("Could not mark alert as read.");
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        aria-expanded={open}
        aria-label="In-app notifications"
        className={cn(
          "relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer",
          tone === "dark"
            ? "border-navy-border bg-navy-surface text-on-navy hover:bg-navy-surface/80"
            : "border-border bg-surface text-ink hover:bg-subtle"
        )}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-label={`${unreadCount} unread notifications`}
            className="telemetry absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface text-ink shadow-[var(--shadow-elevated)]">
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              aria-label="Refresh notifications"
              className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink cursor-pointer"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-200/80">
            {error && (
              <div className="flex items-center justify-between gap-2 bg-[var(--status-danger-bg)]/50 px-3.5 py-2.5 text-xs text-danger">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void loadNotifications()}
                  className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}
            {loading && items.length === 0 ? (
              <div className="space-y-2.5 p-3.5" aria-label="Loading notifications">
                <div className="h-3.5 w-2/3 animate-pulse rounded bg-subtle" />
                <div className="h-3 w-full animate-pulse rounded bg-subtle" />
                <div className="h-3.5 w-1/2 animate-pulse rounded bg-subtle" />
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-sm font-semibold text-ink">Nothing new.</p>
              </div>
            ) : (
              items.map((item) => {
                const actionPath =
                  typeof item.payload?.actionPath === "string" &&
                  item.payload.actionPath.startsWith("/") &&
                  !item.payload.actionPath.startsWith("//")
                    ? item.payload.actionPath
                    : null;
                const displaySubject = formatCustomerNotificationSubject(
                  item.subject,
                  item.event_type
                );
                const displayBody = formatCustomerNotificationBody(
                  item.payload?.summaryText
                );

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "px-3.5 py-2.5 text-xs space-y-1",
                      !item.read_at && "bg-[var(--status-info-bg)]/45"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-ink">{displaySubject}</p>
                      {!item.read_at && (
                        <button
                          type="button"
                          onClick={() => void markRead(item.id)}
                          aria-label="Mark notification as read"
                          title="Mark as read"
                          className="shrink-0 rounded p-1 text-accent hover:bg-subtle cursor-pointer"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {displayBody && (
                      <p className="line-clamp-2 text-xs text-ink-secondary leading-relaxed">
                        {displayBody}
                      </p>
                    )}
                    <div className="flex items-center justify-between pt-0.5">
                      <LocalDateTime
                        iso={item.created_at}
                        variant="dateTime"
                        className="telemetry text-[10px] text-ink-muted"
                      />
                      {actionPath && (
                        <Link
                          href={actionPath}
                          onClick={() => {
                            if (!item.read_at) void markRead(item.id);
                            setOpen(false);
                          }}
                          className="text-[11px] font-semibold text-accent hover:underline"
                        >
                          Open &rarr;
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
