import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminDashboardClient } from "@/components/admin/admin-dashboard-client";
import { UnauthorizedState } from "@/components/ui";
import { resolveWorkspaceForMemberships } from "@/lib/domain/routing";
import { getAdminDashboardData } from "@/lib/server/admin";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import AdminLoading from "./loading";

export const metadata: Metadata = {
  title: "Admin Console",
};

async function AdminDashboardLoader() {
  const ctx = await requireAuthenticatedPage();
  const isAdmin = ctx.profile?.account_role === "admin";

  if (!isAdmin) {
    const memberships = await getUserProjectMemberships(ctx.userId);
    const returnHref = resolveWorkspaceForMemberships(
      memberships,
      ctx.profile?.account_role
    );
    const returnLabel =
      returnHref === "/manager"
        ? "Go to Manager Workspace"
        : returnHref === "/worker"
        ? "Go to Worker Workspace"
        : returnHref === "/client"
        ? "Go to Client Portal"
        : "Go to Account Status";
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA] px-4">
        <UnauthorizedState
          title="Administrator Access Required"
          description="Your account does not have global Administrator permissions to view the Admin Console."
          returnHref={returnHref}
          returnLabel={returnLabel}
        />
      </div>
    );
  }

  const data = await getAdminDashboardData();

  return (
    <AdminDashboardClient
      currentAdminId={ctx.userId}
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      initialData={data}
    />
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminLoading />}>
      <AdminDashboardLoader />
    </Suspense>
  );
}
