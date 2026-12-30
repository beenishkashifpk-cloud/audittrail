import { CardSkeleton } from "@/components/ui";

export default function AdminLoading() {
  return (
    <div
      className="flex min-h-screen bg-[#F5F7FA]"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Loading Admin Console…</span>
      <div className="hidden w-64 shrink-0 bg-[#102A43] lg:block" />
      <div className="flex flex-1 flex-col">
        <div className="h-16 border-b border-[#D9E2EC] bg-white" />
        <div className="mx-auto w-full max-w-[1440px] space-y-6 p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <CardSkeleton />
            <CardSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}
