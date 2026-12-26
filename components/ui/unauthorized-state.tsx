import Link from "next/link";
import { Lock } from "lucide-react";

export interface UnauthorizedStateProps {
  title?: string;
  description?: string;
  returnHref?: string;
  returnLabel?: string;
}

/**
 * Stitch v2 403 Unauthorized Access state component.
 */
export function UnauthorizedState({
  title = "Unauthorized Role Access",
  description = "Your account does not have permission to view this workspace or resource.",
  returnHref = "/login",
  returnLabel = "Return to Sign In",
}: UnauthorizedStateProps) {
  return (
    <div className="mx-auto my-12 max-w-lg rounded-xl border border-border bg-surface p-8 text-center shadow-[var(--shadow-card)]">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)]">
        <Lock className="h-6 w-6" aria-hidden="true" />
      </div>
      <h2 className="font-headline text-lg font-semibold text-ink">{title}</h2>
      <p className="mt-2 text-sm text-ink-secondary">{description}</p>
      <div className="mt-5">
        <Link
          href={returnHref}
          className="inline-flex items-center justify-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-subtle transition-colors"
        >
          {returnLabel}
        </Link>
      </div>
    </div>
  );
}
