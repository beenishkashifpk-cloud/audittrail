import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WelcomeClient } from "@/components/welcome/welcome-client";
import { CardSkeleton } from "@/components/ui";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "Pending Project Access",
};

async function WelcomeLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const workspace = resolveWorkspaceForMemberships(
    memberships,
    ctx.profile?.account_role
  );

  if (workspace !== "/welcome") {
    redirect(workspace);
  }

  return (
    <WelcomeClient
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
    />
  );
}

export default function WelcomePage() {
  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-screen flex-col bg-canvas"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <span className="sr-only">Loading account status…</span>
          <header className="border-b border-border bg-surface">
            <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
              <div className="h-5 w-28 animate-pulse rounded bg-subtle" />
              <div className="h-8 w-24 animate-pulse rounded-lg bg-subtle" />
            </div>
          </header>
          <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
            <div className="w-full max-w-lg">
              <CardSkeleton />
            </div>
          </main>
        </div>
      }
    >
      <WelcomeLoader />
    </Suspense>
  );
}
