import { Suspense } from "react";
import { WorkerLayoutProvider } from "@/components/layout/worker-shell";
import { WorkerContentSkeleton } from "@/components/worker/worker-content-skeleton";

/**
 * Persistent Worker shell layout.
 * Keeps top header, mobile bottom dock, and NotificationBell mounted across `/worker/*`
 * route transitions. Per-page authorization stays strictly enforced in each Server Component.
 */
export default function WorkerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <WorkerLayoutProvider>
      <Suspense fallback={<WorkerContentSkeleton variant="dashboard" />}>
        {children}
      </Suspense>
    </WorkerLayoutProvider>
  );
}
