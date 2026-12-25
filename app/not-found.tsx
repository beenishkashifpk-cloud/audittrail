import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Compass, LogIn } from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/public-shell";
import { Card, CardContent } from "@/components/ui";

export const metadata: Metadata = {
  title: "Page Not Found",
  description:
    "The requested AuditTrail page could not be found. Return home or sign in to your workspace.",
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <PublicHeader />

      <main
        aria-labelledby="not-found-heading"
        className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
      >
        <Card className="w-full max-w-lg text-center">
          <CardContent className="p-6 sm:p-10">
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-[var(--status-info-border)] bg-accent-soft text-[var(--brand-primary-ink)]">
              <Compass className="h-6 w-6" aria-hidden="true" />
            </div>

            <p className="telemetry text-xs font-semibold tracking-wider text-ink-muted uppercase">
              Error 404
            </p>

            <h1
              id="not-found-heading"
              className="mt-2 font-headline text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
            >
              Page not found
            </h1>

            <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-ink-secondary">
              Sorry, we could not find that page. It may have been moved,
              renamed, or the link might be outdated.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-center">
              <Link
                href="/"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-accent bg-accent px-4 text-sm font-semibold text-white shadow-xs transition-colors duration-120 ease-out hover:bg-accent-hover sm:w-auto"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                Back to Home
              </Link>
              <Link
                href="/login"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-ink shadow-xs transition-colors duration-120 ease-out hover:bg-subtle sm:w-auto"
              >
                <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>

      <PublicFooter />
    </div>
  );
}
