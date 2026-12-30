import { Suspense } from "react";
import { ClientLayoutProvider } from "@/components/layout/client-shell";
import { ClientContentSkeleton } from "@/components/client/client-content-skeleton";

/**
 * Persistent Client Portal layout.
 * Keeps top header, navigation, and NotificationBell mounted across `/client/*`
 * route transitions. Per-page authorization remains strictly enforced in each Server Component.
 */
export default function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClientLayoutProvider>
      <Suspense fallback={<ClientContentSkeleton variant="dashboard" />}>
        {children}
      </Suspense>
    </ClientLayoutProvider>
  );
}
