"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/ui";

const publicLinks = [
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#features", label: "Capabilities" },
  { href: "/#security", label: "Accountability" },
  { href: "/#preview", label: "Preview" },
];

export function PublicHeader() {
  const [menuOpen, setMenuOpen] = React.useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label="AuditTrail Home" className="shrink-0">
          <BrandLogo size="md" />
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 lg:flex"
        >
          {publicLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-2 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 lg:flex">
          <Link
            href="/login"
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            Sign In
          </Link>
          <Link
            href="/signup"
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-accent-hover"
          >
            Get Started
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle lg:hidden"
        >
          {menuOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-border bg-surface px-4 py-4 lg:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col space-y-1">
            {publicLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
            <Link
              href="/login"
              onClick={() => setMenuOpen(false)}
              className="rounded-lg border border-border-strong px-4 py-2.5 text-center text-sm font-medium text-ink hover:bg-subtle"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              onClick={() => setMenuOpen(false)}
              className="rounded-lg bg-accent px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-accent-hover"
            >
              Get Started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer id="about" className="border-t border-slate-200/80 bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <BrandLogo size="md" />
            <p className="max-w-sm text-sm leading-relaxed text-ink-secondary">
              Verifiable milestone evidence and client progress reporting for
              construction and commercial solar teams.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold tracking-wider text-ink uppercase">
              Platform
            </h3>
            <ul className="space-y-2 text-sm text-ink-secondary">
              <li>
                <Link href="/#how-it-works" className="hover:text-ink">
                  How It Works
                </Link>
              </li>
              <li>
                <Link href="/#features" className="hover:text-ink">
                  Capabilities
                </Link>
              </li>
              <li>
                <Link href="/#security" className="hover:text-ink">
                  Accountability
                </Link>
              </li>
              <li>
                <Link href="/#preview" className="hover:text-ink">
                  Illustrative Preview
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold tracking-wider text-ink uppercase">
              Access &amp; Data
            </h3>
            <ul className="space-y-2 text-sm text-ink-secondary">
              <li>
                <Link href="/signup" className="hover:text-ink">
                  Get Started
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-ink">
                  Sign In
                </Link>
              </li>
              <li>
                Weather records by{" "}
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-ink underline decoration-border-strong underline-offset-2 hover:text-accent"
                >
                  Open-Meteo.com
                </a>{" "}
                (CC BY 4.0)
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-slate-200/80 pt-6 text-xs text-ink-muted sm:flex-row sm:items-center">
          <p>&copy; 2026 AuditTrail. All rights reserved.</p>
          <p>Private evidence storage · Role-based project access</p>
        </div>
      </div>
    </footer>
  );
}
