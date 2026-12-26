"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ClipboardList,
  History,
  LogOut,
  ShieldCheck,
  User,
} from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";

export interface WorkerShellProps {
  pageTitle?: string;
  backHref?: string;
  userName?: string;
  userEmail?: string;
  authorizedRoles?: string[];
  onSignOut?: () => void;
  children: React.ReactNode;
}

const workerTabs = [
  { href: "/worker", label: "Tasks", icon: ClipboardList, exact: true },
  { href: "/worker/capture", label: "Take Photo", icon: Camera },
  { href: "/worker/submissions", label: "History", icon: History },
];

/**
 * Mobile-first Field Worker shell:
 * Sticky Deep Navy header, Escape/outside-click-dismissed account menu,
 * and sticky touch-friendly bottom navigation dock on phones.
 */
export function WorkerShell({
  pageTitle = "My Tasks",
  backHref,
  userName = "Field Worker",
  userEmail,
  authorizedRoles = ["Worker"],
  onSignOut,
  children,
}: WorkerShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const accountRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!accountOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        accountRef.current &&
        !accountRef.current.contains(event.target as Node)
      ) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountOpen]);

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
    <div className="flex min-h-screen flex-col bg-canvas pb-20 md:pb-0">
      {/* Deep Navy Mobile-First Header */}
      <header className="sticky top-0 z-30 border-b border-navy-border bg-navy text-on-navy">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6 md:h-16">
          <div className="flex min-w-0 items-center gap-2.5">
            {backHref ? (
              <Link
                href={backHref}
                aria-label="Go back"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-navy-surface"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                href="/worker"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white"
                aria-label="AuditTrail Worker Home"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <h1 className="truncate font-headline text-base font-semibold tracking-tight text-on-navy sm:text-lg">
              {pageTitle}
            </h1>
          </div>

          {/* Tablet / Desktop Inline Nav */}
          <nav aria-label="Worker Navigation" className="hidden items-center gap-1 md:flex">
            {workerTabs.map((item) => {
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
                      : "text-on-navy-surface hover:bg-navy-surface hover:text-on-navy"
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Notifications + Account Menu */}
          <div ref={accountRef} className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
            <NotificationBell tone="dark" />
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-expanded={accountOpen}
              aria-label="Account menu"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1.5 text-on-navy transition-colors hover:bg-navy-surface cursor-pointer sm:px-2"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-navy-border bg-navy-surface text-[11px] font-bold">
                {initials || "FW"}
              </span>
              <ChevronDown className="h-4 w-4 text-on-navy-surface" aria-hidden="true" />
            </button>

            {accountOpen && (
              <div className="absolute right-0 top-13 z-40 w-60 rounded-xl border border-slate-200 bg-surface p-3 text-ink shadow-[var(--shadow-elevated)]">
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
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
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

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 sm:py-6">
        {children}
      </main>

      {/* Sticky 3-Tab Mobile Bottom Dock (44px+ touch targets) */}
      <nav
        aria-label="Mobile Field Navigation"
        className="fixed right-0 bottom-0 left-0 z-30 grid h-16 grid-cols-3 border-t border-slate-200/90 bg-surface/95 backdrop-blur-xs md:hidden"
      >
        {workerTabs.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors",
                active ? "text-accent" : "text-ink-secondary hover:text-ink"
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
