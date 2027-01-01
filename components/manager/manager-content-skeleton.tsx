import { CardSkeleton } from "@/components/ui";

export type ManagerSkeletonVariant =
  | "dashboard"
  | "projects"
  | "workspace"
  | "reviews"
  | "inspector"
  | "penalties";

/**
 * Content-only route skeleton rendered inside the persistent Manager layout.
 * Never duplicates the sidebar or header, preventing blank/white route flashes.
 */
export function ManagerContentSkeleton({
  variant = "dashboard",
}: {
  variant?: ManagerSkeletonVariant;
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
          <div className="h-5 w-64 max-w-full animate-pulse rounded-md bg-subtle" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <CardSkeleton />
            </div>
            <div className="xl:col-span-5">
              <CardSkeleton />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CardSkeleton />
            </div>
            <div className="lg:col-span-5">
              <CardSkeleton />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CardSkeleton />
            </div>
            <div className="lg:col-span-5">
              <CardSkeleton />
            </div>
          </div>
        </>
      )}

      {variant === "projects" && (
        <>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="h-6 w-40 animate-pulse rounded-md bg-subtle" />
              <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-subtle" />
            </div>
            <div className="flex gap-2">
              <div className="h-9 w-48 animate-pulse rounded-lg bg-subtle" />
              <div className="h-9 w-24 animate-pulse rounded-lg bg-subtle" />
              <div className="h-9 w-24 animate-pulse rounded-lg bg-subtle" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        </>
      )}

      {variant === "workspace" && (
        <>
          <CardSkeleton />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CardSkeleton />
            </div>
            <div className="lg:col-span-5">
              <CardSkeleton />
            </div>
          </div>
          <CardSkeleton />
        </>
      )}

      {(variant === "reviews" || variant === "penalties") && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <CardSkeleton />
          <CardSkeleton />
        </>
      )}

      {variant === "inspector" && (
        <>
          <CardSkeleton />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CardSkeleton />
            </div>
            <div className="lg:col-span-5">
              <CardSkeleton />
            </div>
          </div>
          <CardSkeleton />
        </>
      )}
    </div>
  );
}
