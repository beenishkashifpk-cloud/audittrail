"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Camera,
  ClipboardList,
  History,
  LogOut,
  User,
} from "lucide-react";
import { BrandLogo, Badge } from "@/components/ui";
import { cn } from "@/lib/utils/cn";

export interface WorkerShellProps {
  userName?: string;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const workerNav = [
  { href: "/worker", label: "Assigned", icon: ClipboardList, exact: true },
  { href: "/worker/capture", label: "Capture", icon: Camera },
  { href: "/worker/submissions", label: "Submissions", icon: History },
  { href: "/settings", label: "Profile", icon: User },
];

/**
 * Mobile-first field operations layout: high-contrast outdoor-readable header
 * and thumb-reachable bottom navigation on small screens.
 */
export function WorkerShell({
  userName = "Field Worker",
  onSignOut,
  children,
}: WorkerShellProps) {
  const pathname = usePathname();
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex min-h-screen flex-col bg-canvas pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/worker">
              <BrandLogo size="sm" />
            </Link>
            <Badge tone="warning" className="hidden sm:inline-flex">
              Field Mode
            </Badge>
          </div>

          <nav aria-label="Worker navigation" className="hidden items-center gap-1 md:flex">
            {workerNav.map((item) => {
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

          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-medium text-ink-secondary sm:inline">
              {userName}
            </span>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile field navigation"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-border bg-surface/95 backdrop-blur-sm md:hidden"
      >
        <div className="grid grid-cols-4">
          {workerNav.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-15 flex-col items-center justify-center gap-1 px-2 py-2 text-[11px] font-semibold transition-colors",
                  active ? "text-accent" : "text-ink-muted hover:text-ink"
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
