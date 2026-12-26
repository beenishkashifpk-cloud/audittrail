"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, LogOut, RefreshCw, Settings, ShieldCheck } from "lucide-react";
import { Alert, BrandLogo, Button } from "@/components/ui";

export interface WelcomeClientProps {
  userName: string;
  userEmail: string;
}

export function WelcomeClient({ userName, userEmail }: WelcomeClientProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);
  const [signOutError, setSignOutError] = React.useState<string | null>(null);

  async function handleSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      const res = await fetch("/api/auth/signout", { method: "POST" });
      if (!res.ok) {
        setSignOutError(
          "Unable to sign out right now. Please try again in a moment."
        );
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      setSignOutError(
        "Network error while signing out. Check your connection and try again."
      );
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/welcome" aria-label="AuditTrail Account Status">
            <BrandLogo size="sm" />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/settings"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Account Settings</span>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              loading={signingOut}
              onClick={handleSignOut}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-elevated)] sm:p-8">
          {signOutError && (
            <Alert tone="danger" className="mb-5">
              {signOutError}
            </Alert>
          )}
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-accent">
              <Clock className="h-6 w-6" aria-hidden="true" />
            </div>

            <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
              Account Active — Pending Project Access
            </h1>

            <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-secondary">
              Welcome, <span className="font-semibold text-ink">{userName}</span>.
              Your account is signed in and verified, but it has not been assigned
              to any project yet.
            </p>
          </div>

          <div className="mt-6 rounded-xl border border-border bg-canvas p-4">
            <p className="text-xs font-semibold text-ink-muted uppercase tracking-wide">
              Registered Account Email
            </p>
            <p className="telemetry mt-1 text-sm font-semibold text-ink break-all">
              {userEmail}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
              Share this email with a Project Manager or workspace administrator so
              they can assign you as a Manager, Worker, or Client on an authorized
              project.
            </p>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3.5 text-xs leading-relaxed text-ink-secondary">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-verified"
              aria-hidden="true"
            />
            <p>
              For workspace security, new accounts cannot open Manager, Worker, or
              Client dashboards or create projects until granted access by an
              authorized Project Manager or administrator.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Button
              type="button"
              fullWidth
              size="lg"
              onClick={() => router.refresh()}
              className="min-h-[44px]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh Access
            </Button>
            <Link
              href="/settings"
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface px-5 text-sm font-semibold text-ink shadow-xs transition-colors hover:bg-subtle"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              Account Settings
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
