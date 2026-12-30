import { CardSkeleton } from "@/components/ui";

export type ClientSkeletonVariant = "dashboard" | "gallery" | "detail";

/**
 * Content-only route skeleton rendered inside the persistent Client layout.
 * Avoids duplicating the header during route transitions.
 */
export function ClientContentSkeleton({
  variant = "dashboard",
}: {
  variant?: ClientSkeletonVariant;
}) {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading page content…</span>

      {variant === "dashboard" && (
        <>
          <CardSkeleton />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
        </>
      )}

      {variant === "gallery" && (
        <>
          <CardSkeleton />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        </>
      )}

      {variant === "detail" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <CardSkeleton />
          </div>
          <div className="lg:col-span-5">
            <CardSkeleton />
          </div>
        </div>
      )}
    </div>
  );
}
