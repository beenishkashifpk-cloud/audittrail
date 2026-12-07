"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Eye, FolderKanban, LogOut, ShieldCheck } from "lucide-react";
import { BrandLogo, Badge } from "@/components/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";

export interface ClientShellProps {
  userName?: string;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const clientNav = [
  { href: "/client", label: "Authorized Projects", icon: FolderKanban, exact: true },
  { href: "/client/evidence", label: "Approved Evidence", icon: ShieldCheck },
];

/**
 * Clean executive progress-monitoring portal for authorized Clients.
 * Read-only by default; strictly omits manager controls and worker-private telemetry.
 */
export function ClientShell({
  userName = "Client Viewer",
  onSignOut,
  children,
}: ClientShellProps) {
  const pathname = usePathname();
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Link href="/client">
              <BrandLogo size="sm" />
            </Link>
            <Badge tone="verified">
              <Eye className="h-3 w-3" aria-hidden="true" />
              Client Portal
            </Badge>
          </div>

          <nav aria-label="Client navigation" className="hidden items-center gap-1 sm:flex">
            {clientNav.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-brand text-white"
                      : "text-ink-secondary hover:bg-subtle hover:text-ink"
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <NotificationBell tone="light" />
            <span className="hidden text-xs font-medium text-ink-secondary md:inline">
              {userName}
            </span>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
