"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  Eye,
  Fingerprint,
  FolderKanban,
  Lock,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/public-shell";
import { cn } from "@/lib/utils/cn";

type PreviewTab = "manager" | "worker" | "client";

type StatusTone = "verified" | "warning" | "info";

const previewModes: Record<
  PreviewTab,
  {
    label: string;
    contextLabel: string;
    milestone: string;
    site: string;
    statusLabel: string;
    statusTone: StatusTone;
    signals: Array<{ label: string; value: string; tone: StatusTone }>;
  }
> = {
  manager: {
    label: "Manager Review",
    contextLabel: "Review Queue · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    statusLabel: "Pending Manager Decision",
    statusTone: "warning",
    signals: [
      { label: "Location check", value: "Inside 150m site boundary", tone: "verified" },
      { label: "Photo check", value: "No exact duplicate match", tone: "verified" },
      { label: "Evidence link", value: "Private, sign-in required", tone: "info" },
    ],
  },
  worker: {
    label: "Worker Capture",
    contextLabel: "Field Flow · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    statusLabel: "Receipt Confirmed",
    statusTone: "info",
    signals: [
      { label: "Capture mode", value: "Live site camera photo", tone: "verified" },
      { label: "Site context", value: "Attached to milestone", tone: "verified" },
      { label: "Next step", value: "Awaiting Manager review", tone: "warning" },
    ],
  },
  client: {
    label: "Client Portal",
    contextLabel: "Read-Only Portal · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    statusLabel: "Approved for Client",
    statusTone: "verified",
    signals: [
      { label: "Progress rule", value: "Approved milestones only", tone: "verified" },
      { label: "Photo access", value: "Private viewing link", tone: "info" },
      { label: "Internal notes", value: "Hidden by default", tone: "verified" },
    ],
  },
};

function badgeClasses(tone: StatusTone) {
  if (tone === "verified") {
    return "border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)]";
  }
  if (tone === "warning") {
    return "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)]";
  }
  return "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-ink)]";
}

function valueClasses(tone: StatusTone) {
  if (tone === "verified") return "text-verified";
  if (tone === "warning") return "text-warning";
  return "text-accent";
}

const workflowStages = [
  {
    step: "01",
    icon: FolderKanban,
    title: "Set Up",
    desc: "Manager creates the project, site boundary, and milestones.",
  },
  {
    step: "02",
    icon: Camera,
    title: "Capture",
    desc: "Worker submits live milestone photos with site location.",
  },
  {
    step: "03",
    icon: ClipboardCheck,
    title: "Review",
    desc: "Checks surface review signals while your Manager decides.",
  },
  {
    step: "04",
    icon: Eye,
    title: "Share",
    desc: "Client views approved milestones and private photos only.",
  },
];

const capabilityItems = [
  {
    icon: MapPin,
    title: "Site-aware photo capture",
    desc: "Keep milestone photos tied directly to each project site and its configured boundary instead of scattered chats.",
  },
  {
    icon: Fingerprint,
    title: "Duplicate & similar-photo checks",
    desc: "Flag exact repeats and visually similar uploads early so Managers can review them before sign-off.",
  },
  {
    icon: ClipboardCheck,
    title: "Recorded Manager approvals",
    desc: "Keep approvals, rejection reasons, and optional delay records together in one clear project history.",
    supporting: {
      icon: CloudRain,
      text: "Optional Open-Meteo rainfall records for delay review.",
    },
  },
  {
    icon: Lock,
    title: "Read-only client portal",
    desc: "Share approved progress and photos with clients while pending work and internal notes stay private.",
  },
];

const trustPillars = [
  {
    icon: Lock,
    title: "Private evidence access",
    desc: "Photos stay in private storage and open only through short-lived authorized links.",
  },
  {
    icon: Users,
    title: "Project-based permissions",
    desc: "Manager, Worker, and Client access is verified on the server for every project.",
  },
  {
    icon: ShieldCheck,
    title: "Manager decision log",
    desc: "Approvals and rejection reasons remain preserved in an append-only review history.",
  },
];

export function LandingPage() {
  const [activeTab, setActiveTab] = React.useState<PreviewTab>("manager");
  const currentPreview = previewModes[activeTab];

  return (
    <div id="top" className="flex min-h-screen flex-col bg-canvas text-ink">
      <PublicHeader />

      <main className="flex-1">
        {/* 1. Hero — Product-led with one real jobsite photo + compact Illustrative Preview */}
        <section className="border-b border-border bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-16">
            {/* Copy & CTAs (always first on mobile) */}
            <div className="flex flex-col gap-5 lg:col-span-5">
              <p className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] px-3 py-1 text-xs font-semibold text-[var(--status-verified-ink)]">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Construction &amp; solar project teams</span>
              </p>

              <h1 className="font-headline text-3xl leading-[1.15] font-bold tracking-tight text-ink sm:text-5xl sm:leading-[1.08]">
                Proof of work you can actually audit.
              </h1>

              <p className="max-w-lg text-base leading-relaxed text-ink-secondary sm:text-lg">
                Capture site photos against project milestones, review location
                and photo-check signals, and share only approved progress with
                clients.
              </p>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <Link
                  href="/signup"
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-accent-hover"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/#how-it-works"
                  className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-border-strong bg-surface px-6 py-3 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
                >
                  See How It Works
                </Link>
              </div>

              <ul
                aria-label="Key workflow benefits"
                className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-xs font-semibold text-ink-secondary"
              >
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-verified" aria-hidden="true" />
                  <span>Site-aware capture</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-verified" aria-hidden="true" />
                  <span>Manager-led review</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-verified" aria-hidden="true" />
                  <span>Approved client updates</span>
                </li>
              </ul>
            </div>

            {/* Integrated Hero Visual — 1 local photo + 1 compact HTML/CSS preview */}
            <div id="preview" className="lg:col-span-7">
              <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-navy shadow-[var(--shadow-elevated)] ring-1 ring-slate-900/5">
                {/* Asset 1: Properly licensed local WebP solar site photo */}
                <div className="relative aspect-[3/2] w-full overflow-hidden">
                  <Image
                    src="/images/hero-solar-site.webp"
                    alt="Two solar construction professionals in hard hats and high-visibility vests inspecting a commercial photovoltaic array on site"
                    width={1200}
                    height={800}
                    priority
                    sizes="(max-width: 1024px) 100vw, 58vw"
                    className="h-full w-full object-cover object-center"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-navy/85 via-navy/20 to-navy/25"
                  />

                  {/* Subtle animated site boundary marker */}
                  <div className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-navy/80 px-3 py-1.5 text-xs font-medium text-on-navy backdrop-blur-xs">
                    <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                      <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#5EEAD4]" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#14B8A6]" />
                    </span>
                    <span>Sector B Commercial Solar · 150m site boundary</span>
                  </div>
                </div>

                {/* Asset 2: Compact, genuine HTML/CSS Illustrative Preview card */}
                <div className="animate-fade-up border-t border-navy-border bg-surface p-4 sm:p-5">
                  <div className="flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="telemetry text-[11px] font-medium text-ink-muted">
                        {currentPreview.contextLabel}
                      </p>
                      <p className="mt-0.5 font-headline text-base font-bold text-ink">
                        {currentPreview.milestone}
                      </p>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Preview workspace role"
                      className="grid w-full grid-cols-3 gap-1 rounded-lg bg-subtle p-1 sm:inline-flex sm:w-auto sm:items-center"
                    >
                      {(Object.keys(previewModes) as PreviewTab[]).map((tab) => {
                        const active = activeTab === tab;
                        return (
                          <button
                            key={tab}
                            id={`preview-tab-${tab}`}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            aria-controls="preview-tabpanel"
                            onClick={() => setActiveTab(tab)}
                            className={cn(
                              "flex min-h-[44px] items-center justify-center rounded-md px-1 py-1.5 text-center text-[11px] leading-tight font-semibold transition-colors cursor-pointer sm:min-h-[36px] sm:px-2.5 sm:py-1.5 sm:text-xs sm:whitespace-nowrap",
                              active
                                ? "bg-surface text-ink shadow-xs ring-1 ring-border/80"
                                : "text-ink-secondary hover:text-ink"
                            )}
                          >
                            {previewModes[tab].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    id="preview-tabpanel"
                    role="tabpanel"
                    aria-labelledby={`preview-tab-${activeTab}`}
                    className="mt-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                        <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        <span>{currentPreview.site}</span>
                      </span>
                      <span
                        key={activeTab}
                        className={cn(
                          "animate-badge-reveal inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                          badgeClasses(currentPreview.statusTone)
                        )}
                      >
                        {currentPreview.statusLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {currentPreview.signals.map((sig) => (
                        <div
                          key={sig.label}
                          className="rounded-lg border border-border bg-canvas px-3 py-2"
                        >
                          <p className="text-[11px] font-medium text-ink-muted">
                            {sig.label}
                          </p>
                          <p className={cn("mt-0.5 text-xs font-semibold", valueClasses(sig.tone))}>
                            {sig.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Four-Stage Workflow */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
          <div id="solution" className="sr-only" aria-hidden="true" />
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold tracking-wider text-accent uppercase">
              How It Works
            </p>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Four stages from project setup to client visibility
            </h2>
          </div>

          <ol className="relative mt-9 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-9 right-10 left-10 hidden h-px bg-slate-200 lg:block"
            />
            {workflowStages.map((stage) => {
              const Icon = stage.icon;
              return (
                <li
                  key={stage.step}
                  className="relative flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] transition-colors hover:border-slate-300"
                >
                  <div className="flex items-center justify-between">
                    <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-accent">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="telemetry text-xs font-semibold text-ink-muted">
                      Stage {stage.step}
                    </span>
                  </div>
                  <h3 className="font-headline text-base font-bold text-ink">
                    {stage.title}
                  </h3>
                  <p className="text-sm leading-6 text-ink-secondary">
                    {stage.desc}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>

        {/* 3. Core Capabilities + Compact Accountability Section */}
        <section id="features" className="border-t border-slate-200/80 bg-surface">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold tracking-wider text-verified uppercase">
                Core Capabilities
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Clear verification workflows without scattered site updates
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                Photos, check signals, rework feedback, and client progress stay
                organized by milestone.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {capabilityItems.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.title}
                    className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-canvas/70 p-6 shadow-[var(--shadow-card)] transition-colors hover:border-slate-300"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200/90 bg-surface text-accent shadow-xs">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="font-headline text-base font-bold text-ink">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-6 text-ink-secondary">
                      {item.desc}
                    </p>
                    {item.supporting && (
                      <p className="mt-auto inline-flex items-center gap-1.5 pt-2 text-[13px] leading-5 font-medium text-ink-secondary">
                        <item.supporting.icon className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                        <span>{item.supporting.text}</span>
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Compact Trust & Accountability Band */}
            <div
              id="security"
              className="mt-10 rounded-2xl border border-slate-200/90 bg-canvas/70 p-6 shadow-[var(--shadow-card)] sm:p-8"
            >
              <div className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
                <div className="space-y-2 lg:col-span-4">
                  <p className="text-xs font-semibold tracking-wider text-verified uppercase">
                    Trust &amp; Accountability
                  </p>
                  <h2 className="font-headline text-xl font-bold tracking-tight text-ink sm:text-2xl">
                    Evidence with context. Decisions with accountability.
                  </h2>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-3 lg:col-span-8">
                  {trustPillars.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <div key={pillar.title} className="space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
                          <Icon className="h-4 w-4 shrink-0 text-verified" aria-hidden="true" />
                          <span>{pillar.title}</span>
                        </span>
                        <p className="text-sm leading-relaxed text-ink-secondary">
                          {pillar.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="mt-6 border-t border-slate-200/80 pt-4 text-xs leading-relaxed text-ink-secondary">
                Automated location and photo checks support review. They do not
                independently prove that work was completed or that a person was
                present. Final decisions remain with the Manager.
              </p>
            </div>
          </div>
        </section>

        {/* 4. Final CTA */}
        <section className="relative overflow-hidden bg-navy text-on-navy">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_right,rgba(30,64,175,0.28),transparent_55%)]"
          />
          <div className="relative z-10 mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center lg:px-8 lg:py-16">
            <div className="max-w-xl space-y-2">
              <h2 className="font-headline text-2xl font-bold tracking-tight text-on-navy sm:text-3xl">
                Bring clear accountability to every project.
              </h2>
              <p className="text-sm leading-relaxed text-on-navy-surface/90 sm:text-base">
                Create a private account for project access, or sign in to your
                assigned Manager, Worker, or Client workspace.
              </p>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Link
                href="/signup"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-surface px-6 py-3 text-sm font-semibold text-ink shadow-xs transition-colors hover:bg-subtle"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[48px] items-center justify-center rounded-lg border border-white/20 bg-white/5 px-6 py-3 text-sm font-semibold text-on-navy transition-colors hover:bg-white/10"
              >
                Sign In
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Footer */}
      <PublicFooter />
    </div>
  );
}
