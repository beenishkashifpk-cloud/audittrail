"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  Eye,
  FolderKanban,
  LogOut,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { BrandLogo, Badge } from "@/components/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";

export interface ClientShellProps {
  userName?: string;
  userEmail?: string;
  authorizedRoles?: string[];
  onSignOut?: () => void;
  children: React.ReactNode;
}

const clientNav = [
  { href: "/client", label: "Overview", icon: FolderKanban, exact: true },
  { href: "/client/evidence", label: "Approved Evidence", icon: ShieldCheck },
];

/**
 * Stitch v2 Clean executive progress-monitoring portal for authorized Clients.
 * Read-only by default; strictly omits manager controls and worker-private telemetry.
 */
export function ClientShell({
  userName = "Client Viewer",
  userEmail,
  authorizedRoles = ["Client"],
  onSignOut,
  children,
}: ClientShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const initials = userName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    setSigningOut(true);
    try {
      await fetch("/api/auth/signout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <Link href="/client" className="shrink-0">
              <BrandLogo size="sm" />
            </Link>
            <Badge tone="verified" className="hidden sm:inline-flex">
              <Eye className="h-3 w-3" aria-hidden="true" />
              Read-Only Client Portal
            </Badge>
            <nav aria-label="Client navigation" className="hidden items-center gap-1 md:flex ml-2">
              {clientNav.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
                      active
                        ? "bg-accent text-white"
                        : "text-ink-secondary hover:bg-subtle hover:text-ink"
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="relative flex items-center gap-2.5 shrink-0">
            <NotificationBell tone="light" />
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-expanded={accountOpen}
              aria-label="Client account menu"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-subtle cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[10px] font-bold text-on-navy">
                {initials || "CL"}
              </span>
              <span className="hidden sm:inline max-w-28 truncate">{userName}</span>
              <ChevronDown className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            </button>

            {accountOpen && (
              <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-border bg-surface p-3 shadow-[var(--shadow-elevated)]">
                <div className="border-b border-border pb-2.5">
                  <p className="truncate text-xs font-semibold text-ink">{userName}</p>
                  {userEmail && (
                    <p className="truncate text-[11px] text-ink-muted">{userEmail}</p>
                  )}
                  <p className="mt-1 text-[11px] font-medium text-verified">
                    Authorized Role(s): {authorizedRoles.join(", ")}
                  </p>
                </div>
                <div className="mt-2 flex flex-col gap-1">
                  <Link
                    href="/settings"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    Profile &amp; Settings
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-danger hover:bg-[var(--status-danger-bg)] cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    {signingOut ? "Signing out..." : "Sign Out"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <nav
          aria-label="Mobile Client Navigation"
          className="flex items-center gap-4 border-t border-border px-4 py-2 md:hidden overflow-x-auto"
        >
          {clientNav.map((item) => {
            const active = isActive(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold",
                  active
                    ? "bg-accent text-white"
                    : "text-ink-secondary hover:text-ink"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
