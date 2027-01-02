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
  Loader2,
  LogOut,
  ShieldCheck,
  User,
} from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";
import "@/components/worker/worker-theme.css";

export interface WorkerShellProps {
  pageTitle?: string;
  backHref?: string;
  userName?: string;
  userEmail?: string;
  authorizedRoles?: string[];
  onSignOut?: () => void;
  children: React.ReactNode;
}

interface WorkerShellMeta {
  pageTitle: string;
  backHref?: string;
  userName: string;
  userEmail?: string;
  authorizedRoles: string[];
}

interface WorkerLayoutContextValue {
  syncMeta: (next: WorkerShellMeta) => void;
  setOnSignOut: (handler: (() => void) | undefined) => void;
}

const WorkerLayoutContext =
  React.createContext<WorkerLayoutContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

const workerTabs = [
  { href: "/worker", label: "Tasks", icon: ClipboardList, exact: true },
  { href: "/worker/capture", label: "Take Photo", icon: Camera },
  { href: "/worker/submissions", label: "History", icon: History },
];

function getDefaultTitleForPath(pathname: string): {
  title: string;
  backHref?: string;
} {
  if (pathname === "/worker/capture") {
    return { title: "Take Photo", backHref: "/worker" };
  }
  if (pathname === "/worker/submissions") {
    return { title: "History", backHref: "/worker" };
  }
  if (pathname === "/settings") {
    return { title: "Profile", backHref: "/worker" };
  }
  return { title: "My Tasks", backHref: undefined };
}

function WorkerDesktopNavItems({ pathname }: { pathname: string }) {
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label="Worker Navigation" className="hidden items-center gap-1.5 md:flex">
      {workerTabs.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "worker-nav-item inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold",
              active
                ? "worker-btn-amber worker-btn-shimmer"
                : "text-[#D9E2EC] hover:bg-[#1B3A57]/85 hover:text-white"
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function WorkerMobileDockItems({ pathname }: { pathname: string }) {
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      aria-label="Mobile Field Navigation"
      className="fixed right-0 bottom-0 left-0 z-30 grid h-16 grid-cols-3 border-t border-[#D9E2EC] bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(16,42,67,0.06)] backdrop-blur-xs md:hidden"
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
              "worker-nav-item flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-xs font-semibold",
              active
                ? "border-t-[3px] border-t-[#F4B740] bg-[#FEF6DF]/75 text-[#102A43]"
                : "text-[#334E68] hover:text-[#102A43]"
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function WorkerDesktopNavWithPathname() {
  const pathname = usePathname();
  return <WorkerDesktopNavItems pathname={pathname} />;
}

function WorkerMobileDockWithPathname() {
  const pathname = usePathname();
  return <WorkerMobileDockItems pathname={pathname} />;
}

function WorkerPathnameTitleSync({
  onPathChange,
}: {
  onPathChange: (next: { title: string; backHref?: string }) => void;
}) {
  const pathname = usePathname();
  useIsomorphicLayoutEffect(() => {
    onPathChange(getDefaultTitleForPath(pathname));
  }, [pathname, onPathChange]);
  return null;
}

interface WorkerShellFrameProps extends WorkerShellMeta {
  showNotifications?: boolean;
  onSignOut?: () => void | Promise<void>;
  children: React.ReactNode;
}

function WorkerShellFrame({
  pageTitle,
  backHref,
  userName,
  userEmail,
  authorizedRoles,
  showNotifications = true,
  onSignOut,
  children,
}: WorkerShellFrameProps) {
  const router = useRouter();
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [signOutError, setSignOutError] = React.useState<string | null>(null);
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

  const initials = (userName || "FW")
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    if (onSignOut) {
      setSigningOut(true);
      setSignOutError(null);
      try {
        await onSignOut();
      } catch {
        setSignOutError("Could not sign out right now. Please try again.");
      } finally {
        setSigningOut(false);
      }
      return;
    }
    setSigningOut(true);
    setSignOutError(null);
    try {
      const res = await fetch("/api/auth/signout", { method: "POST" });
      if (!res.ok) {
        setSignOutError("Could not sign out right now. Please try again.");
        return;
      }
      router.replace("/login");
      router.refresh();
    } catch {
      setSignOutError("Network error while signing out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="worker-portal flex min-h-screen flex-col bg-[#F5F7FA] pb-20 md:pb-0">
      {/* Deep Navy Mobile-First Header */}
      <header className="sticky top-0 z-30 border-b border-[#2C4E6E] bg-[#102A43]/95 backdrop-blur-[10px] text-[#F8FAFC] shadow-[0_2px_10px_rgba(5,18,32,0.16)]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6 md:h-16">
          <div className="flex min-w-0 items-center gap-2.5">
            {backHref ? (
              <Link
                href={backHref}
                aria-label="Go back"
                className="worker-btn-glass-dark backdrop-blur-[8px] flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#F8FAFC]"
              >
                <ArrowLeft
                  className="worker-arrow-left h-5 w-5"
                  aria-hidden="true"
                />
              </Link>
            ) : (
              <Link
                href="/worker"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-[#0B5F59]"
                aria-label="AuditTrail Worker Home"
              >
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </Link>
            )}
            <h1 className="truncate font-headline text-base font-semibold tracking-tight text-white sm:text-lg">
              {pageTitle}
            </h1>
          </div>

          <React.Suspense fallback={<WorkerDesktopNavItems pathname="" />}>
            <WorkerDesktopNavWithPathname />
          </React.Suspense>

          <div ref={accountRef} className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
            {showNotifications && <NotificationBell tone="dark" />}
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-expanded={accountOpen}
              aria-label="Account menu"
              className="worker-btn-glass-dark backdrop-blur-[8px] inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 text-white cursor-pointer sm:px-2.5"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#F4B740]/50 bg-[#1B3A57] text-xs font-bold text-[#F4B740]">
                {initials || "FW"}
              </span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-[#D9E2EC] transition-transform duration-150",
                  accountOpen && "rotate-180"
                )}
                aria-hidden="true"
              />
            </button>

            {accountOpen && (
              <div className="absolute right-0 top-13 z-40 w-64 rounded-xl border border-[#CBD5E1] bg-white/95 backdrop-blur-[12px] p-3 text-[#102A43] shadow-[var(--shadow-elevated)]">
                <div className="border-b border-[#D9E2EC] pb-2.5">
                  <p className="truncate text-sm font-semibold text-[#102A43]">{userName}</p>
                  {userEmail && (
                    <p className="truncate text-xs text-[#52677D]">{userEmail}</p>
                  )}
                  <p className="mt-1.5 inline-flex rounded-full bg-[#FEF6DF] px-2 py-0.5 text-xs font-semibold text-[#78350F]">
                    {authorizedRoles.join(", ")}
                  </p>
                </div>
                {signOutError && (
                  <p className="mt-2 rounded-lg bg-[#FEECEB] px-2.5 py-1.5 text-xs text-[#8A1B12]">
                    {signOutError}
                  </p>
                )}
                <div className="mt-2 flex flex-col gap-1">
                  <Link
                    href="/settings"
                    onClick={() => setAccountOpen(false)}
                    className="worker-nav-item flex min-h-[44px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334E68] hover:bg-[#EDF2F7] hover:text-[#102A43]"
                  >
                    <User className="h-4 w-4" aria-hidden="true" />
                    Profile &amp; Settings
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="worker-nav-item flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#B42318] hover:bg-[#FEECEB] cursor-pointer disabled:opacity-50"
                  >
                    {signingOut ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                    )}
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

      <React.Suspense fallback={<WorkerMobileDockItems pathname="" />}>
        <WorkerMobileDockWithPathname />
      </React.Suspense>
    </div>
  );
}

/**
 * Persistent Worker layout wrapper mounted once in `app/worker/layout.tsx`.
 * Keeps header, mobile dock, and NotificationBell mounted across `/worker/*`
 * route transitions and avoids unauthenticated notification fetches.
 */
export function WorkerLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [meta, setMeta] = React.useState<WorkerShellMeta>({
    pageTitle: "My Tasks",
    backHref: undefined,
    userName: "Field Worker",
    userEmail: undefined,
    authorizedRoles: ["Worker"],
  });
  const onSignOutRef = React.useRef<(() => void) | undefined>(undefined);

  const syncMeta = React.useCallback((next: WorkerShellMeta) => {
    setMeta((prev) => {
      if (
        prev.pageTitle === next.pageTitle &&
        prev.backHref === next.backHref &&
        prev.userName === next.userName &&
        prev.userEmail === next.userEmail &&
        prev.authorizedRoles.join(",") === next.authorizedRoles.join(",")
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const setOnSignOut = React.useCallback((handler: (() => void) | undefined) => {
    onSignOutRef.current = handler;
  }, []);

  const handleLayoutSignOut = React.useCallback(async () => {
    if (onSignOutRef.current) {
      onSignOutRef.current();
      return;
    }
    const res = await fetch("/api/auth/signout", { method: "POST" });
    if (!res.ok) {
      throw new Error("SIGNOUT_FAILED");
    }
    router.replace("/login");
    router.refresh();
  }, [router]);

  const handlePathChange = React.useCallback(
    (next: { title: string; backHref?: string }) => {
      setMeta((prev) =>
        prev.pageTitle === next.title && prev.backHref === next.backHref
          ? prev
          : { ...prev, pageTitle: next.title, backHref: next.backHref }
      );
    },
    []
  );

  const contextValue = React.useMemo<WorkerLayoutContextValue>(
    () => ({ syncMeta, setOnSignOut }),
    [syncMeta, setOnSignOut]
  );

  return (
    <WorkerLayoutContext.Provider value={contextValue}>
      <React.Suspense fallback={null}>
        <WorkerPathnameTitleSync onPathChange={handlePathChange} />
      </React.Suspense>
      <WorkerShellFrame
        pageTitle={meta.pageTitle}
        backHref={meta.backHref}
        userName={meta.userName}
        userEmail={meta.userEmail}
        authorizedRoles={meta.authorizedRoles}
        showNotifications={Boolean(meta.userEmail)}
        onSignOut={handleLayoutSignOut}
      >
        {children}
      </WorkerShellFrame>
    </WorkerLayoutContext.Provider>
  );
}

/**
 * Worker workspace shell.
 * Inside `app/worker/layout.tsx`, syncs page metadata without unmounting the
 * persistent header, mobile dock, or NotificationBell.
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
  const layout = React.useContext(WorkerLayoutContext);
  const rolesKey = authorizedRoles.join(",");

  useIsomorphicLayoutEffect(() => {
    if (!layout) return;
    layout.syncMeta({
      pageTitle,
      backHref,
      userName,
      userEmail,
      authorizedRoles: rolesKey ? rolesKey.split(",") : ["Worker"],
    });
  }, [layout, pageTitle, backHref, userName, userEmail, rolesKey]);

  React.useEffect(() => {
    if (!layout) return;
    layout.setOnSignOut(onSignOut);
    return () => {
      layout.setOnSignOut(undefined);
    };
  }, [layout, onSignOut]);

  if (layout) {
    return <>{children}</>;
  }

  return (
    <WorkerShellFrame
      pageTitle={pageTitle}
      backHref={backHref}
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      onSignOut={onSignOut}
    >
      {children}
    </WorkerShellFrame>
  );
}
