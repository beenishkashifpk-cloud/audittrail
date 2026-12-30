import { Suspense } from "react";
import { ManagerLayoutProvider } from "@/components/layout/manager-shell";
import { ManagerContentSkeleton } from "@/components/manager/manager-content-skeleton";

/**
 * Persistent Manager shell layout.
 * Keeps navigation, header, and NotificationBell mounted across `/manager/*`
 * route transitions without blocking on database queries.
 * Per-page authorization remains strictly enforced inside each Server Component.
 */
export default function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ManagerLayoutProvider>
      <Suspense fallback={<ManagerContentSkeleton variant="dashboard" />}>
        {children}
      </Suspense>
    </ManagerLayoutProvider>
  );
}
