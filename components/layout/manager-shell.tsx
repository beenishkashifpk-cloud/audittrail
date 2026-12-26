"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CheckSquare,
  ChevronDown,
  CloudRain,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";

export interface ManagerShellProps {
  pageTitle?: string;
  userName?: string;
  userEmail?: string;
  authorizedRoles?: string[];
  pendingReviewCount?: number;
  headerAction?: React.ReactNode;
  onSignOut?: () => void;
  children: React.ReactNode;
}

const workspaceNavItems = [
  { href: "/manager", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/manager/projects", label: "Projects & Sites", icon: FolderKanban },
  { href: "/manager/reviews", label: "Evidence Review", icon: CheckSquare },
  { href: "/manager/penalties", label: "Delays & Weather", icon: CloudRain },
];

const accountNavItems = [
  { href: "/settings", label: "Account & Settings", icon: Settings },
];

/**
 * Stitch v2 Manager Command Center layout:
 * Persistent 256px Deep Navy (#0F172A) left sidebar with precision cobalt active pills,
 * responsive mobile drawer (< 1024px), and authorized-role-only Account menu.
 */
export function ManagerShell({
  pageTitle = "Manager Dashboard",
  userName = "Project Manager",
  userEmail,
  authorizedRoles = ["Manager"],
  pendingReviewCount = 0,
  headerAction,
  onSignOut,
  children,
}: ManagerShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const accountRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!accountOpen && !mobileOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        accountOpen &&
        accountRef.current &&
        !accountRef.current.contains(event.target as Node)
      ) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountOpen, mobileOpen]);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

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

  const initials = userName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-navy text-on-navy">
      <div className="flex flex-col gap-6 p-5">
        <div className="flex items-center justify-between">
          <Link href="/manager" onClick={() => setMobileOpen(false)}>
            <BrandLogo size="md" tone="dark" />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-on-navy-surface hover:bg-navy-surface lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Manager Navigation" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-on-navy-surface/55 uppercase">
              Workspace
            </p>
            {workspaceNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-120",
                    active
                      ? "bg-accent font-semibold text-white"
                      : "font-medium text-on-navy-surface hover:bg-navy-surface hover:text-on-navy"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.href === "/manager/reviews" && pendingReviewCount > 0 && (
                    <span className="telemetry inline-flex min-w-[20px] items-center justify-center rounded-full bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-warning-ink)]">
                      {pendingReviewCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-on-navy-surface/55 uppercase">
              Account
            </p>
            {accountNavItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-120",
                    active
                      ? "bg-accent font-semibold text-white"
                      : "font-medium text-on-navy-surface hover:bg-navy-surface hover:text-on-navy"
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-navy-surface text-xs font-semibold text-on-navy">
            {initials || "AT"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-on-navy">{userName}</p>
            <p className="truncate text-[11px] text-on-navy-surface/70">
              {authorizedRoles.join(" · ")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Persistent 256px Deep Navy Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-white/10 bg-navy lg:flex lg:flex-col">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-navy/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-72 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200/80 bg-surface/95 px-3 backdrop-blur-xs sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-surface text-ink transition-colors hover:bg-subtle lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="truncate font-headline text-base font-semibold tracking-tight text-ink sm:text-[22px]">
              {pageTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {headerAction}
            <NotificationBell tone="light" />

            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-expanded={accountOpen}
                aria-label="Account menu"
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[10px] font-bold text-on-navy">
                  {initials || "AT"}
                </span>
                <span className="hidden max-w-28 truncate sm:inline">{userName}</span>
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              </button>

              {accountOpen && (
                <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-slate-200 bg-surface p-3 shadow-[var(--shadow-elevated)]">
                  <div className="border-b border-slate-200/80 pb-2.5">
                    <p className="truncate text-xs font-semibold text-ink">{userName}</p>
                    {userEmail && (
                      <p className="truncate text-[11px] text-ink-muted">{userEmail}</p>
                    )}
                    <p className="mt-1 text-[11px] font-medium text-accent">
                      {authorizedRoles.length === 1 ? "Role" : "Roles"}:{" "}
                      {authorizedRoles.join(", ")}
                    </p>
                  </div>
                  <div className="mt-2 flex flex-col gap-1">
                    <Link
                      href="/settings"
                      onClick={() => setAccountOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
                    >
                      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                      Profile &amp; Settings
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-danger transition-colors hover:bg-[var(--status-danger-bg)] cursor-pointer disabled:opacity-50"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      {signingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
