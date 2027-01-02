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
  Loader2,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";
import "@/components/manager/manager-theme.css";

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

interface ManagerShellMeta {
  pageTitle: string;
  userName: string;
  userEmail?: string;
  authorizedRoles: string[];
  pendingReviewCount: number;
}

interface ManagerLayoutContextValue {
  syncMeta: (next: ManagerShellMeta) => void;
  setOnSignOut: (handler: (() => void) | undefined) => void;
  setHeaderAction: (node: React.ReactNode) => void;
}

const ManagerLayoutContext =
  React.createContext<ManagerLayoutContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

const workspaceNavItems = [
  { href: "/manager", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/manager/projects", label: "Projects & Sites", icon: FolderKanban },
  { href: "/manager/reviews", label: "Evidence Review", icon: CheckSquare },
  { href: "/manager/penalties", label: "Delays & Weather", icon: CloudRain },
];

const accountNavItems = [
  { href: "/settings", label: "Account & Settings", icon: Settings },
];

function getInitials(userName: string): string {
  const parts = userName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PM";
  return parts
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function getDefaultTitleForPath(pathname: string): string {
  if (pathname === "/manager") return "Manager Dashboard";
  if (pathname === "/manager/projects") return "Projects & Sites";
  if (pathname.startsWith("/manager/projects/")) return "Project Workspace";
  if (pathname === "/manager/reviews") return "Evidence Review";
  if (pathname.startsWith("/manager/reviews/")) return "Review Submission";
  if (pathname === "/manager/penalties") return "Delays & Weather";
  if (pathname === "/settings") return "Profile & Account";
  return "Manager Dashboard";
}

interface ManagerShellFrameProps extends ManagerShellMeta {
  headerAction?: React.ReactNode;
  showNotifications?: boolean;
  onSignOut?: () => void | Promise<void>;
  children: React.ReactNode;
}

function ManagerNavItems({
  pathname,
  pendingReviewCount,
  isAdmin,
  onNavigate,
}: {
  pathname: string;
  pendingReviewCount: number;
  isAdmin: boolean;
  onNavigate: () => void;
}) {
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label="Manager Navigation" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-[#9FB3C8] uppercase">
          Workspace
        </p>
        {workspaceNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "manager-nav-link flex min-h-[42px] items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm",
                active
                  ? "manager-nav-active"
                  : "font-medium text-[#D9E2EC] hover:bg-[#1B3A57] hover:text-white"
              )}
            >
              <span className="flex items-center gap-3">
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.href === "/manager/reviews" && pendingReviewCount > 0 && (
                <span
                  className={cn(
                    "telemetry inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold",
                    active
                      ? "bg-[#102A43] text-[#F4B740]"
                      : "bg-[#F4B740] text-[#102A43]"
                  )}
                >
                  {pendingReviewCount}
                </span>
              )}
            </Link>
          );
        })}
      </div>

      <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
        <p className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-[#9FB3C8] uppercase">
          Account
        </p>
        {isAdmin && (
          <Link
            href="/admin"
            onClick={onNavigate}
            className="manager-nav-link flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-[#F4B740] hover:bg-[#1B3A57] hover:text-white"
          >
            <ShieldCheck className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span>Admin Console</span>
          </Link>
        )}
        {accountNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "manager-nav-link flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm",
                active
                  ? "manager-nav-active"
                  : "font-medium text-[#D9E2EC] hover:bg-[#1B3A57] hover:text-white"
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function ManagerSidebarNavWithPathname({
  pendingReviewCount,
  isAdmin,
  onNavigate,
}: {
  pendingReviewCount: number;
  isAdmin: boolean;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  return (
    <ManagerNavItems
      pathname={pathname}
      pendingReviewCount={pendingReviewCount}
      isAdmin={isAdmin}
      onNavigate={onNavigate}
    />
  );
}

function ManagerPathnameTitleSync({
  onPathChange,
}: {
  onPathChange: (defaultTitle: string) => void;
}) {
  const pathname = usePathname();
  useIsomorphicLayoutEffect(() => {
    onPathChange(getDefaultTitleForPath(pathname));
  }, [pathname, onPathChange]);
  return null;
}

function ManagerShellFrame({
  pageTitle,
  userName,
  userEmail,
  authorizedRoles,
  pendingReviewCount,
  headerAction,
  showNotifications = true,
  onSignOut,
  children,
}: ManagerShellFrameProps) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [signOutError, setSignOutError] = React.useState<string | null>(null);
  const accountRef = React.useRef<HTMLDivElement | null>(null);
  const menuButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = React.useRef<HTMLButtonElement | null>(null);
  const wasMobileOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (mobileOpen) {
      wasMobileOpenRef.current = true;
      drawerCloseRef.current?.focus();
    } else if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [mobileOpen]);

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

  const initials = getInitials(userName);
  const isAdmin = authorizedRoles.includes("Admin");
  const closeMobile = React.useCallback(() => setMobileOpen(false), []);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#102A43] text-on-navy">
      <div className="flex flex-col gap-6 p-5">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/manager"
            onClick={closeMobile}
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <BrandLogo size="md" tone="dark" />
          </Link>
          <button
            ref={drawerCloseRef}
            type="button"
            onClick={closeMobile}
            aria-label="Close navigation menu"
            className="manager-btn-glass-dark backdrop-blur-[8px] flex h-10 w-10 items-center justify-center rounded-lg text-[#D9E2EC] hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <React.Suspense
          fallback={
            <ManagerNavItems
              pathname=""
              pendingReviewCount={pendingReviewCount}
              isAdmin={isAdmin}
              onNavigate={closeMobile}
            />
          }
        >
          <ManagerSidebarNavWithPathname
            pendingReviewCount={pendingReviewCount}
            isAdmin={isAdmin}
            onNavigate={closeMobile}
          />
        </React.Suspense>
      </div>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3 rounded-lg bg-[#1B3A57]/60 px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#F4B740]/40 bg-[#102A43] text-xs font-bold text-[#F4B740]">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{userName}</p>
            <p className="truncate text-xs text-[#BCCCDC]">
              {authorizedRoles.join(" · ")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="manager-portal flex min-h-screen bg-[#F5F7FA]">
      <a
        href="#manager-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:border focus:border-[#F4B740] focus:bg-[#102A43] focus:px-3.5 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Persistent 256px Navy Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-white/10 bg-[#102A43] lg:flex lg:flex-col">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          id="manager-mobile-drawer"
          className="fixed inset-0 z-50 flex bg-[#102A43]/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Manager navigation"
            className="h-full w-72 max-w-[85vw] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-1.5 border-b border-[#CBD5E1]/90 bg-white/92 backdrop-blur-[10px] px-2.5 shadow-[0_1px_3px_rgba(16,42,67,0.05)] sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-controls="manager-mobile-drawer"
              aria-label="Open navigation menu"
              className="manager-shell-icon-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#102A43] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="truncate font-headline text-[13.5px] min-[390px]:text-[15px] font-bold tracking-tight text-[#102A43] sm:text-xl">
              {pageTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {headerAction ? (
              <>
                <div className="flex h-10 items-center gap-1.5 sm:gap-2">
                  {headerAction}
                </div>
                <div
                  className="hidden h-6 w-px bg-[#D9E2EC] sm:block"
                  aria-hidden="true"
                />
              </>
            ) : null}
            {showNotifications && <NotificationBell tone="light" />}

            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-expanded={accountOpen}
                aria-label="Account menu"
                className="manager-btn-glass backdrop-blur-[8px] inline-flex h-10 w-10 items-center justify-center rounded-lg px-0 text-xs font-semibold text-[#102A43] cursor-pointer sm:w-auto sm:justify-start sm:gap-2 sm:px-3"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#102A43] text-[11px] font-bold text-[#F4B740] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
                  {initials}
                </span>
                <span className="hidden max-w-32 truncate sm:inline">{userName}</span>
                <ChevronDown
                  className={cn(
                    "hidden h-3.5 w-3.5 text-[#486581] sm:block transition-transform duration-150",
                    accountOpen && "rotate-180"
                  )}
                  aria-hidden="true"
                />
              </button>

              {accountOpen && (
                <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-[#CBD5E1] bg-white/95 backdrop-blur-[12px] p-3 shadow-[var(--shadow-elevated)]">
                  <div className="border-b border-[#D9E2EC] pb-2.5">
                    <p className="truncate text-sm font-semibold text-[#102A43]">
                      {userName}
                    </p>
                    {userEmail && (
                      <p className="truncate text-xs text-[#52677D]">{userEmail}</p>
                    )}
                    <p className="mt-1.5 inline-flex rounded-full bg-[#E6F4F2] px-2 py-0.5 text-xs font-semibold text-[#0F766E]">
                      {authorizedRoles.join(", ")}
                    </p>
                  </div>
                  {signOutError && (
                    <p className="mt-2 rounded-lg bg-[#FEECEB] px-2.5 py-1.5 text-xs text-[#8A1B12]">
                      {signOutError}
                    </p>
                  )}
                  <div className="mt-2 flex flex-col gap-1">
                    {isAdmin && (
                      <Link
                        href="/admin"
                        onClick={() => setAccountOpen(false)}
                        className="manager-nav-link flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#102A43] hover:bg-[#FEF6DF]"
                      >
                        <ShieldCheck className="h-4 w-4 text-[#A16207]" aria-hidden="true" />
                        Admin Console
                      </Link>
                    )}
                    <Link
                      href="/settings"
                      onClick={() => setAccountOpen(false)}
                      className="manager-nav-link flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334E68] hover:bg-[#EDF2F7] hover:text-[#102A43]"
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      Profile &amp; Settings
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="manager-nav-link flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#B42318] hover:bg-[#FEECEB] cursor-pointer disabled:opacity-50"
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

        <main
          id="manager-main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 outline-none sm:px-6 sm:py-6 lg:px-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

/**
 * Persistent layout wrapper mounted once in `app/manager/layout.tsx`.
 * Keeps sidebar, header, and NotificationBell mounted across Manager route changes
 * to eliminate blank white flashes and duplicate notification fetches.
 */
export function ManagerLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [meta, setMeta] = React.useState<ManagerShellMeta>({
    pageTitle: "Manager Dashboard",
    userName: "Project Manager",
    userEmail: undefined,
    authorizedRoles: ["Manager"],
    pendingReviewCount: 0,
  });
  const [headerAction, setHeaderActionState] =
    React.useState<React.ReactNode>(null);
  const onSignOutRef = React.useRef<(() => void) | undefined>(undefined);

  const syncMeta = React.useCallback((next: ManagerShellMeta) => {
    setMeta((prev) => {
      if (
        prev.pageTitle === next.pageTitle &&
        prev.userName === next.userName &&
        prev.userEmail === next.userEmail &&
        prev.pendingReviewCount === next.pendingReviewCount &&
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

  const setHeaderAction = React.useCallback((node: React.ReactNode) => {
    setHeaderActionState(node);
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

  const handlePathTitle = React.useCallback((defaultTitle: string) => {
    setMeta((prev) =>
      prev.pageTitle === defaultTitle ? prev : { ...prev, pageTitle: defaultTitle }
    );
  }, []);

  const contextValue = React.useMemo<ManagerLayoutContextValue>(
    () => ({ syncMeta, setOnSignOut, setHeaderAction }),
    [syncMeta, setOnSignOut, setHeaderAction]
  );

  return (
    <ManagerLayoutContext.Provider value={contextValue}>
      <React.Suspense fallback={null}>
        <ManagerPathnameTitleSync onPathChange={handlePathTitle} />
      </React.Suspense>
      <ManagerShellFrame
        pageTitle={meta.pageTitle}
        userName={meta.userName}
        userEmail={meta.userEmail}
        authorizedRoles={meta.authorizedRoles}
        pendingReviewCount={meta.pendingReviewCount}
        headerAction={headerAction}
        showNotifications={Boolean(meta.userEmail)}
        onSignOut={handleLayoutSignOut}
      >
        {children}
      </ManagerShellFrame>
    </ManagerLayoutContext.Provider>
  );
}

/**
 * Manager workspace shell.
 * Inside `app/manager/layout.tsx`, syncs page metadata and `headerAction` into
 * the persistent shell after hydration (avoiding portal SSR mismatches)
 * without unmounting the sidebar or NotificationBell.
 * Outside it (e.g. `/settings` for Managers), renders the standalone frame directly.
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
  const layout = React.useContext(ManagerLayoutContext);
  const rolesKey = authorizedRoles.join(",");

  useIsomorphicLayoutEffect(() => {
    if (!layout) return;
    layout.syncMeta({
      pageTitle,
      userName,
      userEmail,
      authorizedRoles: rolesKey ? rolesKey.split(",") : ["Manager"],
      pendingReviewCount,
    });
  }, [layout, pageTitle, userName, userEmail, rolesKey, pendingReviewCount]);

  useIsomorphicLayoutEffect(() => {
    if (!layout) return;
    layout.setHeaderAction(headerAction ?? null);
  }, [layout, headerAction]);

  useIsomorphicLayoutEffect(() => {
    if (!layout) return;
    return () => {
      layout.setHeaderAction(null);
    };
  }, [layout]);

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
    <ManagerShellFrame
      pageTitle={pageTitle}
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={headerAction}
      onSignOut={onSignOut}
    >
      {children}
    </ManagerShellFrame>
  );
}
