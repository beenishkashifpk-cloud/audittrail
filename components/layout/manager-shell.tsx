"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CheckSquare,
  CloudRain,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { BrandLogo, Badge } from "@/components/ui";
import { cn } from "@/lib/utils/cn";

export interface ManagerShellProps {
  userName?: string;
  userEmail?: string;
  pendingReviewCount?: number;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const navItems = [
  { href: "/manager", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/manager/projects", label: "Projects & Sites", icon: FolderKanban },
  { href: "/manager/reviews", label: "Review Queue", icon: CheckSquare },
  { href: "/manager/penalties", label: "Weather & Penalties", icon: CloudRain },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function ManagerShell({
  userName = "Project Manager",
  userEmail,
  pendingReviewCount = 0,
  onSignOut,
  children,
}: ManagerShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <Link href="/manager" onClick={() => setMobileOpen(false)}>
          <BrandLogo size="sm" showSubtitle />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-ink-muted hover:bg-subtle lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="px-4 pt-4 pb-2">
        <Badge tone="info" className="w-full justify-center py-1">
          Manager Workspace
        </Badge>
      </div>

      <nav aria-label="Manager navigation" className="flex-1 space-y-1 px-3 py-2">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-brand text-white shadow-xs"
                  : "text-ink-secondary hover:bg-subtle hover:text-ink"
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </span>
              {item.href === "/manager/reviews" && pendingReviewCount > 0 && (
                <span
                  className={cn(
                    "telemetry rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    active
                      ? "bg-accent text-white"
                      : "bg-accent-soft text-accent"
                  )}
                >
                  {pendingReviewCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border p-4">
        <div className="mb-3 truncate">
          <p className="truncate text-sm font-semibold text-ink">{userName}</p>
          {userEmail && (
            <p className="truncate text-xs text-ink-muted">{userEmail}</p>
          )}
        </div>
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign Out
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-brand/50 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-72 bg-surface shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-surface/95 px-4 backdrop-blur-sm lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg p-2 text-ink hover:bg-subtle"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <BrandLogo size="sm" />
          <div className="w-9" aria-hidden="true" />
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
