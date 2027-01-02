import { CardSkeleton } from "@/components/ui";

export type WorkerSkeletonVariant = "dashboard" | "capture" | "submissions" | "profile";

/**
 * Content-only route skeleton rendered inside the persistent Worker layout.
 * Avoids duplicating the header or bottom dock during route changes.
 */
export function WorkerContentSkeleton({
  variant = "dashboard",
}: {
  variant?: WorkerSkeletonVariant;
}) {
  return (
    <div
      className={
        variant === "capture"
          ? "mx-auto flex max-w-md flex-col gap-4"
          : "mx-auto flex max-w-2xl flex-col gap-5"
      }
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading page content…</span>

      {variant === "dashboard" && (
        <>
          <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-subtle" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
          <CardSkeleton />
        </>
      )}

      {variant === "capture" && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="h-9 animate-pulse rounded-lg bg-subtle" />
            <div className="h-9 animate-pulse rounded-lg bg-subtle" />
            <div className="h-9 animate-pulse rounded-lg bg-subtle" />
          </div>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </>
      )}

      {variant === "submissions" && (
        <>
          <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-subtle" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
          <CardSkeleton />
        </>
      )}

      {variant === "profile" && (
        <>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </>
      )}
    </div>
  );
}
