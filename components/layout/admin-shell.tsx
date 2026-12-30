"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ChevronDown,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/ui";
import { cn } from "@/lib/utils/cn";
import "@/components/manager/manager-theme.css";

export type AdminSectionTab = "overview" | "users" | "projects" | "activity";

export interface AdminShellProps {
  activeTab: AdminSectionTab;
  onTabChange: (tab: AdminSectionTab) => void;
  userName: string;
  userEmail: string;
  unassignedCount: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}

const navItems: Array<{
  id: AdminSectionTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "users", label: "Users", icon: Users },
  { id: "projects", label: "Projects & Roles", icon: FolderKanban },
  { id: "activity", label: "Audit Activity", icon: Activity },
];

const tabTitles: Record<AdminSectionTab, string> = {
  overview: "Admin Overview",
  users: "User Management",
  projects: "Projects & Roles",
  activity: "Audit Activity",
};

function getInitials(userName: string): string {
  const parts = userName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AD";
  return parts
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function AdminShell({
  activeTab,
  onTabChange,
  userName,
  userEmail,
  unassignedCount,
  refreshing = false,
  onRefresh,
  children,
}: AdminShellProps) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [signOutError, setSignOutError] = React.useState<string | null>(null);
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

  const handleSignOut = async () => {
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

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#102A43] text-on-navy">
      <div className="flex flex-col gap-6 p-5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onTabChange("overview");
              setMobileOpen(false);
            }}
            className="cursor-pointer rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740]"
          >
            <BrandLogo size="md" tone="dark" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#D9E2EC] transition-colors hover:bg-[#1B3A57] hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Admin Navigation" className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <p className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-[#9FB3C8] uppercase">
              Administration
            </p>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onTabChange(item.id);
                    setMobileOpen(false);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150",
                    active
                      ? "manager-nav-active"
                      : "font-medium text-[#D9E2EC] hover:bg-[#1B3A57] hover:text-white"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "users" && unassignedCount > 0 && (
                    <span
                      className={cn(
                        "telemetry inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-semibold",
                        active
                          ? "bg-[#102A43] text-[#F4B740]"
                          : "bg-[#F4B740] text-[#102A43]"
                      )}
                    >
                      {unassignedCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1 border-t border-white/10 pt-4">
            <p className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-[#9FB3C8] uppercase">
              Workspaces &amp; Account
            </p>
            <Link
              href="/manager"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[#D9E2EC] transition-colors duration-150 hover:bg-[#1B3A57] hover:text-white"
            >
              <FolderKanban className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span>Manager Workspace</span>
            </Link>
            <Link
              href="/settings"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[#D9E2EC] transition-colors duration-150 hover:bg-[#1B3A57] hover:text-white"
            >
              <Settings className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span>Account &amp; Settings</span>
            </Link>
          </div>
        </nav>
      </div>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3 rounded-lg bg-[#1B3A57]/60 px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#F4B740]/40 bg-[#102A43] text-xs font-bold text-[#F4B740]">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{userName}</p>
            <p className="flex items-center gap-1 truncate text-xs text-[#F4B740]">
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              Global Admin
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="manager-portal flex min-h-screen bg-[#F5F7FA]">
      <aside className="hidden w-64 shrink-0 border-r border-white/10 bg-[#102A43] lg:flex lg:flex-col">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#102A43]/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
            className="h-full w-72 max-w-[85vw] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-[#D9E2EC] bg-white/95 px-3 backdrop-blur-xs sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex min-h-[40px] min-w-[40px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#D9E2EC] bg-white text-[#102A43] transition-colors hover:bg-[#EDF2F7] lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-headline text-base font-semibold tracking-tight text-[#102A43] sm:text-xl">
                {tabTitles[activeTab]}
              </h1>
            </div>
            <span className="hidden items-center gap-1 rounded-full border border-[#F4D685] bg-[#FEF7E0] px-2.5 py-0.5 text-xs font-semibold text-[#78350F] sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Console
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Refresh admin data"
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D9E2EC] bg-white px-3 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7] disabled:opacity-55"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {refreshing ? "Refreshing..." : "Refresh"}
                </span>
              </button>
            )}

            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-expanded={accountOpen}
                aria-label="Account menu"
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-2.5 text-xs font-semibold text-[#102A43] transition-colors hover:bg-[#EDF2F7]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#102A43] text-[11px] font-bold text-[#F4B740]">
                  {initials}
                </span>
                <span className="hidden max-w-32 truncate sm:inline">
                  {userName}
                </span>
                <ChevronDown
                  className="h-3.5 w-3.5 text-[#52677D]"
                  aria-hidden="true"
                />
              </button>

              {accountOpen && (
                <div className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-[#D9E2EC] bg-white p-3 shadow-[var(--shadow-elevated)]">
                  <div className="border-b border-[#D9E2EC] pb-2.5">
                    <p className="truncate text-sm font-semibold text-[#102A43]">
                      {userName}
                    </p>
                    <p className="truncate text-xs text-[#52677D]">{userEmail}</p>
                    <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#E6F4F2] px-2 py-0.5 text-xs font-semibold text-[#0F766E]">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Global Admin
                    </p>
                  </div>
                  {signOutError && (
                    <p className="mt-2 rounded-lg bg-[#FEECEB] px-2.5 py-1.5 text-xs text-[#8A1B12]">
                      {signOutError}
                    </p>
                  )}
                  <div className="mt-2 flex flex-col gap-1">
                    <Link
                      href="/manager"
                      onClick={() => setAccountOpen(false)}
                      className="flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334E68] transition-colors hover:bg-[#EDF2F7] hover:text-[#102A43]"
                    >
                      <FolderKanban className="h-4 w-4" aria-hidden="true" />
                      Manager Workspace
                    </Link>
                    <Link
                      href="/settings"
                      onClick={() => setAccountOpen(false)}
                      className="flex min-h-[38px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-[#334E68] transition-colors hover:bg-[#EDF2F7] hover:text-[#102A43]"
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      Profile &amp; Settings
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleSignOut()}
                      className="flex min-h-[38px] w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#B42318] transition-colors hover:bg-[#FEECEB] disabled:opacity-50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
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
