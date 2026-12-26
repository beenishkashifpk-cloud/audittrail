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
        <div className="mx-auto max-w-lg p-8">
          <CardSkeleton />
        </div>
      }
    >
      <WelcomeLoader />
    </Suspense>
  );
}
