"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  Eye,
  FolderKanban,
  Images,
  LogOut,
  Settings,
  User,
} from "lucide-react";
import { BrandLogo, Badge } from "@/components/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { cn } from "@/lib/utils/cn";
import "@/components/client/client-theme.css";

export interface ClientShellProps {
  userName?: string;
  userEmail?: string;
  authorizedRoles?: string[];
  onSignOut?: () => void;
  children: React.ReactNode;
}

interface ClientShellMeta {
  userName: string;
  userEmail?: string;
  authorizedRoles: string[];
}

interface ClientLayoutContextValue {
  syncMeta: (next: ClientShellMeta) => void;
  setOnSignOut: (handler: (() => void) | undefined) => void;
}

const ClientLayoutContext =
  React.createContext<ClientLayoutContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

const clientNav = [
  { href: "/client", label: "Overview", icon: FolderKanban, exact: true },
  { href: "/client/evidence", label: "Approved Photos", icon: Images },
  { href: "/settings", label: "Profile", icon: User, exact: true },
];

function ClientDesktopNavItems({ pathname }: { pathname: string }) {
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label="Client navigation" className="ml-2 hidden items-center gap-1 md:flex">
      {clientNav.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors",
              active
                ? "bg-[#102A43] text-white shadow-xs"
                : "text-[#334E68] hover:bg-[#EDF2F7] hover:text-[#102A43]"
            )}
          >
            <Icon
              className={cn("h-4 w-4", active ? "text-[#F4B740]" : "text-[#52677D]")}
              aria-hidden="true"
            />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ClientMobileNavItems({ pathname }: { pathname: string }) {
  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      aria-label="Mobile Client Navigation"
      className="flex items-center gap-1.5 overflow-x-auto border-t border-[#D9E2EC] bg-[#F8FAFC] px-4 py-2 md:hidden"
    >
      {clientNav.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href, item.exact);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
              active
                ? "bg-[#102A43] text-white shadow-xs"
                : "text-[#334E68] hover:bg-[#EDF2F7] hover:text-[#102A43]"
            )}
          >
            <Icon
              className={cn("h-3.5 w-3.5", active ? "text-[#F4B740]" : "text-[#52677D]")}
              aria-hidden="true"
            />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ClientDesktopNavWithPathname() {
  const pathname = usePathname();
  return <ClientDesktopNavItems pathname={pathname} />;
}

function ClientMobileNavWithPathname() {
  const pathname = usePathname();
  return <ClientMobileNavItems pathname={pathname} />;
}

interface ClientShellFrameProps extends ClientShellMeta {
  showNotifications?: boolean;
  onSignOut?: () => void | Promise<void>;
  children: React.ReactNode;
}

function ClientShellFrame({
  userName,
  userEmail,
  authorizedRoles,
  showNotifications = true,
  onSignOut,
  children,
}: ClientShellFrameProps) {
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

  const initials = (userName || "CL")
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
    <div className="client-portal flex min-h-screen flex-col bg-[#F5F7FA]">
      <header className="sticky top-0 z-30 border-t-[3px] border-t-[#102A43] border-b border-[#CBD5E1] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
            <Link href="/client" className="shrink-0">
              <BrandLogo size="sm" />
            </Link>
            <Badge tone="verified" className="hidden sm:inline-flex">
              <Eye className="h-3 w-3" aria-hidden="true" />
              View Only
            </Badge>
            <React.Suspense fallback={<ClientDesktopNavItems pathname="" />}>
              <ClientDesktopNavWithPathname />
            </React.Suspense>
          </div>

          <div ref={accountRef} className="relative flex shrink-0 items-center gap-2 sm:gap-2.5">
            {showNotifications && <NotificationBell tone="light" />}
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-expanded={accountOpen}
              aria-label="Client account menu"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-2.5 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7] cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#102A43] text-xs font-bold text-[#F4B740]">
                {initials || "CL"}
              </span>
              <span className="hidden max-w-28 truncate sm:inline">{userName}</span>
              <ChevronDown className="h-3.5 w-3.5 text-[#52677D]" aria-hidden="true" />
            </button>

            {accountOpen && (
              <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-[#D9E2EC] bg-white p-3 shadow-[var(--shadow-elevated)]">
                <div className="border-b border-[#D9E2EC] pb-2.5">
                  <p className="truncate text-sm font-semibold text-[#102A43]">{userName}</p>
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
                  <Link
                    href="/settings"
                    onClick={() => setAccountOpen(false)}
                    className="flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334E68] transition-colors hover:bg-[#EDF2F7] hover:text-[#102A43]"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    Profile &amp; Settings
                  </Link>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#B42318] transition-colors hover:bg-[#FEECEB] cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    {signingOut ? "Signing out..." : "Sign Out"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <React.Suspense fallback={<ClientMobileNavItems pathname="" />}>
          <ClientMobileNavWithPathname />
        </React.Suspense>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}

/**
 * Persistent Client Portal layout wrapper mounted once in `app/client/layout.tsx`.
 * Keeps header, nav, and NotificationBell mounted across `/client/*` routes and
 * defers notification fetching until authenticated metadata syncs.
 */
export function ClientLayoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [meta, setMeta] = React.useState<ClientShellMeta>({
    userName: "Client Viewer",
    userEmail: undefined,
    authorizedRoles: ["Client"],
  });
  const onSignOutRef = React.useRef<(() => void) | undefined>(undefined);

  const syncMeta = React.useCallback((next: ClientShellMeta) => {
    setMeta((prev) => {
      if (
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

  const contextValue = React.useMemo<ClientLayoutContextValue>(
    () => ({ syncMeta, setOnSignOut }),
    [syncMeta, setOnSignOut]
  );

  return (
    <ClientLayoutContext.Provider value={contextValue}>
      <ClientShellFrame
        userName={meta.userName}
        userEmail={meta.userEmail}
        authorizedRoles={meta.authorizedRoles}
        showNotifications={Boolean(meta.userEmail)}
        onSignOut={handleLayoutSignOut}
      >
        {children}
      </ClientShellFrame>
    </ClientLayoutContext.Provider>
  );
}

/**
 * Clean read-only progress portal shell for authorized Clients.
 * Omits internal manager controls and private field details.
 */
export function ClientShell({
  userName = "Client Viewer",
  userEmail,
  authorizedRoles = ["Client"],
  onSignOut,
  children,
}: ClientShellProps) {
  const layout = React.useContext(ClientLayoutContext);
  const rolesKey = authorizedRoles.join(",");

  useIsomorphicLayoutEffect(() => {
    if (!layout) return;
    layout.syncMeta({
      userName,
      userEmail,
      authorizedRoles: rolesKey ? rolesKey.split(",") : ["Client"],
    });
  }, [layout, userName, userEmail, rolesKey]);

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
    <ClientShellFrame
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      onSignOut={onSignOut}
    >
      {children}
    </ClientShellFrame>
  );
}
