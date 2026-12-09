"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  Copy,
  Database,
  Eye,
  FileCheck2,
  Fingerprint,
  FolderKanban,
  Lock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/public-shell";
import { cn } from "@/lib/utils/cn";

type PreviewTab = "manager" | "worker" | "client";

const previewModes: Record<
  PreviewTab,
  {
    label: string;
    barTitle: string;
    milestone: string;
    site: string;
    coords: string;
    statusOneLabel: string;
    statusOneTone: "verified" | "warning" | "info";
    statusTwoLabel: string;
    statusTwoTone: "verified" | "warning" | "info";
    metrics: Array<{ label: string; value: string; highlight?: "verified" | "warning" | "info" }>;
    footnote: string;
  }
> = {
  manager: {
    label: "Manager Review",
    barTitle: "Manager Inspector · Illustrative Preview",
    milestone: "Roof Mounting Rails",
    site: "Site B-02 · Pasadena",
    coords: "34.1478° N, 118.1445° W",
    statusOneLabel: "Verification: Needs Review",
    statusOneTone: "warning",
    statusTwoLabel: "Review: Pending Decision",
    statusTwoTone: "warning",
    metrics: [
      { label: "PostGIS Distance", value: "18m / 100m radius", highlight: "verified" },
      { label: "Exact File (SHA-256)", value: "No exact match", highlight: "verified" },
      { label: "Perceptual pHash", value: "Similar angle · Human review", highlight: "warning" },
    ],
    footnote:
      "System checks remain advisory signals; final approval or mandatory rejection always requires Manager action.",
  },
  worker: {
    label: "Worker Capture",
    barTitle: "Worker Field Flow · Illustrative Preview",
    milestone: "Inverter & Earthing Tie-In",
    site: "Site A-01 · Sector Roof",
    coords: "33.6844° N, 73.0479° E",
    statusOneLabel: "GPS Lock: Inside Radius",
    statusOneTone: "verified",
    statusTwoLabel: "Camera Ready",
    statusTwoTone: "info",
    metrics: [
      { label: "GPS Accuracy", value: "±6.2m reported", highlight: "verified" },
      { label: "Upload Target", value: "Private Evidence Bucket", highlight: "info" },
      { label: "Receipt Confirmation", value: "Idempotent server receipt", highlight: "verified" },
    ],
    footnote:
      "Live browser camera capture binds image bytes and GPS coordinates directly to the assigned milestone.",
  },
  client: {
    label: "Client Portal",
    barTitle: "Client Portal · Illustrative Preview",
    milestone: "Array Racking Phase I",
    site: "Commercial Solar 250kW",
    coords: "Read-Only Portfolio",
    statusOneLabel: "Manager Approved",
    statusOneTone: "verified",
    statusTwoLabel: "Read-Only Access",
    statusTwoTone: "verified",
    metrics: [
      { label: "Completion Progress", value: "Approved milestones only", highlight: "verified" },
      { label: "Signed Gallery TTL", value: "120s private links", highlight: "info" },
      { label: "Internal Rejection Logs", value: "Hidden by default", highlight: "verified" },
    ],
    footnote:
      "Clients view only manager-approved deliverables; unapproved and rejected attempts remain hidden.",
  },
};

function pillStyle(tone: "verified" | "warning" | "info") {
  if (tone === "verified") {
    return "bg-[var(--status-verified-bg)] text-[var(--status-verified-ink)] border-[var(--status-verified-border)]";
  }
  if (tone === "warning") {
    return "bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)] border-[var(--status-warning-border)]";
  }
  return "bg-[var(--status-info-bg)] text-[var(--status-info-ink)] border-[var(--status-info-border)]";
}

export function LandingPage() {
  const [activeTab, setActiveTab] = React.useState<PreviewTab>("manager");
  const currentPreview = previewModes[activeTab];

  return (
    <div id="top" className="flex min-h-screen flex-col bg-canvas text-ink">
      <PublicHeader />

      <main className="flex-1">
        {/* 1. Hero Section */}
        <section className="border-b border-border bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
            <div className="flex flex-col gap-6 lg:col-span-5 animate-fade-up">
              <div className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] px-3 py-1 text-xs font-semibold text-[var(--status-verified-ink)]">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Construction &amp; Solar Evidence Verification</span>
              </div>

              <h1 className="font-headline text-3xl leading-tight font-bold tracking-tight text-ink sm:text-5xl sm:leading-[1.12]">
                Proof of work you can actually audit.
              </h1>

              <p className="max-w-prose text-base leading-relaxed text-ink-secondary sm:text-lg">
                AuditTrail connects field crews, project managers, and clients
                through GPS-fenced milestone capture, duplicate image triage,
                atomic manager sign-off, and weather-aware accountability.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/signup"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-accent-hover"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/#features"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-border-strong bg-surface px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
                >
                  Explore Features
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-border pt-5">
                <div>
                  <p className="font-headline text-base font-bold text-ink sm:text-lg">
                    PostGIS
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Server site radius
                  </p>
                </div>
                <div>
                  <p className="telemetry text-base font-bold text-ink sm:text-lg">
                    SHA-256
                  </p>
                  <p className="text-xs text-ink-secondary">
                    + 64-bit pHash triage
                  </p>
                </div>
                <div>
                  <p className="font-headline text-base font-bold text-ink sm:text-lg">
                    3 Roles
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Manager, Worker, Client
                  </p>
                </div>
              </div>
            </div>

            {/* Interactive Product Architecture Preview */}
            <div id="preview" className="lg:col-span-7 animate-fade-up">
              <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-elevated)]">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-navy px-4 py-3 text-on-navy">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-danger" />
                    <span className="h-2.5 w-2.5 rounded-full bg-warning" />
                    <span className="h-2.5 w-2.5 rounded-full bg-verified" />
                    <span className="telemetry ml-1.5 text-[11px] text-on-navy-surface">
                      {currentPreview.barTitle}
                    </span>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Preview workspace role"
                    className="flex items-center gap-1 rounded-lg bg-navy-surface p-1"
                  >
                    {(Object.keys(previewModes) as PreviewTab[]).map((tab) => {
                      const active = activeTab === tab;
                      return (
                        <button
                          key={tab}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActiveTab(tab)}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                            active
                              ? "bg-accent text-white"
                              : "text-on-navy-surface hover:text-white"
                          )}
                        >
                          {previewModes[tab].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 bg-canvas p-5 md:grid-cols-12">
                  {/* Architectural Vector Solar / Construction Frame Blueprint */}
                  <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface md:col-span-6">
                    <div className="relative flex h-52 items-center justify-center bg-navy p-4">
                      <svg
                        viewBox="0 0 320 180"
                        className="h-full w-full"
                        role="img"
                        aria-label="Illustrative site geofence and milestone verification schematic"
                      >
                        <defs>
                          <pattern
                            id="grid"
                            width="20"
                            height="20"
                            patternUnits="userSpaceOnUse"
                          >
                            <path
                              d="M 20 0 L 0 0 0 20"
                              fill="none"
                              stroke="#1E293B"
                              strokeWidth="1"
                            />
                          </pattern>
                        </defs>
                        <rect width="320" height="180" fill="url(#grid)" rx="8" />
                        <circle
                          cx="160"
                          cy="90"
                          r="68"
                          fill="rgba(15, 118, 110, 0.14)"
                          stroke="#0F766E"
                          strokeWidth="1.5"
                          strokeDasharray="5 4"
                        />
                        <rect
                          x="96"
                          y="58"
                          width="128"
                          height="64"
                          rx="4"
                          fill="#1E293B"
                          stroke="#64748B"
                          strokeWidth="1.5"
                        />
                        <line x1="96" y1="79" x2="224" y2="79" stroke="#334155" strokeWidth="1" />
                        <line x1="96" y1="101" x2="224" y2="101" stroke="#334155" strokeWidth="1" />
                        <line x1="138" y1="58" x2="138" y2="122" stroke="#334155" strokeWidth="1" />
                        <line x1="181" y1="58" x2="181" y2="122" stroke="#334155" strokeWidth="1" />
                        <circle cx="168" cy="84" r="6" fill="#0F766E" />
                        <circle
                          cx="168"
                          cy="84"
                          r="13"
                          fill="none"
                          stroke="#5EEAD4"
                          strokeWidth="1.5"
                          opacity="0.7"
                        />
                      </svg>
                      <span className="telemetry absolute top-3 left-3 rounded-md bg-navy-surface/90 px-2 py-1 text-[10px] font-semibold text-on-navy border border-navy-border">
                        GEOGRAPHY(POINT, 4326)
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border bg-surface px-3.5 py-2.5">
                      <span className="telemetry text-[11px] text-ink-secondary">
                        {currentPreview.coords}
                      </span>
                      <span className="text-[11px] font-semibold text-verified">
                        {currentPreview.site}
                      </span>
                    </div>
                  </div>

                  {/* Structured Telemetry & Decision Preview */}
                  <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4 md:col-span-6">
                    <div className="space-y-3">
                      <div>
                        <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                          Milestone Deliverable
                        </p>
                        <p className="mt-0.5 font-headline text-base font-bold text-ink">
                          {currentPreview.milestone}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                            pillStyle(currentPreview.statusOneTone)
                          )}
                        >
                          {currentPreview.statusOneLabel}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                            pillStyle(currentPreview.statusTwoTone)
                          )}
                        >
                          {currentPreview.statusTwoLabel}
                        </span>
                      </div>

                      <div className="space-y-2 border-t border-border pt-2.5 text-xs">
                        {currentPreview.metrics.map((row) => (
                          <div
                            key={row.label}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-ink-secondary">
                              {row.label}
                            </span>
                            <span
                              className={cn(
                                "telemetry font-semibold",
                                row.highlight === "verified"
                                  ? "text-verified"
                                  : row.highlight === "warning"
                                  ? "text-warning"
                                  : "text-accent"
                              )}
                            >
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <p className="border-t border-border pt-2.5 text-[11px] leading-relaxed text-ink-muted">
                      {currentPreview.footnote}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Problem Section */}
        <section id="problem" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl space-y-2 mb-10">
            <p className="text-xs font-semibold tracking-wider text-accent uppercase">
              Why Field Reporting Breaks Down
            </p>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Chat threads cannot substitute for verifiable site accountability
            </h2>
            <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
              Distributed construction and solar installations routinely lose
              auditability between mobile crews, project managers, and clients.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Eye,
                title: "Opaque Site Progress",
                body: "Project owners struggle to separate completed work from unreviewed or pending tasks without structured completion metrics.",
              },
              {
                icon: ShieldAlert,
                title: "Unverified Photo Evidence",
                body: "Photos shared informally can originate off-site or reuse older captures without distance or fingerprint checks.",
              },
              {
                icon: AlertTriangle,
                title: "Delayed Review & Rework",
                body: "Without a locked review queue and clear rejection reasons, workers wait on approvals or lose track of required recaptures.",
              },
              {
                icon: Copy,
                title: "Disconnected Communication",
                body: "Important deadline, weather delay, and resubmission notes get buried across scattered emails and messaging groups.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--status-danger-bg)] text-danger">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="font-headline text-base font-semibold text-ink">
                    {item.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    {item.body}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* 3. Solution Section */}
        <section id="solution" className="border-y border-border bg-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="space-y-4 lg:col-span-5">
              <p className="text-xs font-semibold tracking-wider text-verified uppercase">
                The AuditTrail Solution
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Automated verification signals paired with human manager authority
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                Every upload passes through server-side PostGIS distance,
                image byte validation, SHA-256 hashing, and perceptual similarity
                checks before reaching a locked Manager review queue.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
              {[
                {
                  icon: MapPin,
                  title: "GPS-Verified Evidence",
                  text: "Server-side PostGIS distance checks classify captures inside, borderline, outside, or requiring manual review.",
                },
                {
                  icon: Camera,
                  title: "Secure Photo Submissions",
                  text: "Magic-byte validation and dimension checks write photos to a private bucket—never public URLs.",
                },
                {
                  icon: Fingerprint,
                  title: "Duplicate Image Detection",
                  text: "SHA-256 flags exact file reuse automatically while 64-bit pHash surfaces visual similarity for human review.",
                },
                {
                  icon: ClipboardCheck,
                  title: "Locked Manager Sign-Off & Client Portal",
                  text: "Row-locked decisions prevent conflicting reviews and reveal only approved milestones to the Client Portal.",
                },
              ].map((sol) => {
                const Icon = sol.icon;
                return (
                  <div
                    key={sol.title}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-canvas p-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--status-verified-bg)] text-verified">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <h3 className="text-sm font-semibold text-ink">
                        {sol.title}
                      </h3>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {sol.text}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. How It Works Section (5-Step Operational Chain) */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl space-y-2 mb-10">
            <p className="text-xs font-semibold tracking-wider text-accent uppercase">
              How It Works
            </p>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              One unbroken chain from field capture to client visibility
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                step: "01",
                icon: FolderKanban,
                title: "Manager creates project",
                desc: "Configures sites, PostGIS geofence radii, timezones, milestones, and crew assignments.",
              },
              {
                step: "02",
                icon: Smartphone,
                title: "Worker submits photo",
                desc: "Captures live site photography on mobile with GPS telemetry and field notes.",
              },
              {
                step: "03",
                icon: Fingerprint,
                title: "System verifies signals",
                desc: "Computes PostGIS site distance, SHA-256 exact match, and 64-bit pHash similarity.",
              },
              {
                step: "04",
                icon: CheckCircle2,
                title: "Manager reviews queue",
                desc: "Inspects short-lived signed evidence and approves or rejects with mandatory reason.",
              },
              {
                step: "05",
                icon: Eye,
                title: "Client tracks progress",
                desc: "Views strictly manager-approved completion percentages and verified photo galleries.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.step}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--status-info-bg)] text-accent">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="telemetry text-xs font-bold text-ink-muted">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="font-headline text-sm font-bold text-ink">
                      {item.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {item.desc}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 5. Features Section (8 Real Platform Capabilities) */}
        <section id="features" className="border-y border-border bg-surface">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2 mb-10">
              <p className="text-xs font-semibold tracking-wider text-accent uppercase">
                Platform Capabilities
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Every verification check runs server-side
              </h2>
              <p className="text-sm text-ink-secondary sm:text-base">
                Built on Next.js App Router and PostgreSQL + PostGIS with clear
                separation between automated verification flags and human decisions.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Users,
                  title: "Role-Based Dashboards",
                  desc: "Tailored Manager command center, mobile-first Worker flow, and read-only Client portal.",
                },
                {
                  icon: MapPin,
                  title: "PostGIS Geofence Checks",
                  desc: "Authoritative spherical distance against each site's configured meters radius and accuracy rules.",
                },
                {
                  icon: ShieldCheck,
                  title: "SHA-256 Duplicate Check",
                  desc: "Race-safe advisory-locked lookup blocks unnoticed exact byte-for-byte photo resubmissions.",
                },
                {
                  icon: Fingerprint,
                  title: "64-Bit pHash Similarity",
                  desc: "DCT perceptual hashing detects resized or re-saved lookalikes as Needs Review without accusing fraud.",
                },
                {
                  icon: FileCheck2,
                  title: "Atomic Review Queue",
                  desc: "PostgreSQL FOR UPDATE row locking and idempotency keys prevent conflicting simultaneous approvals.",
                },
                {
                  icon: CloudRain,
                  title: "Weather-Aware Penalties",
                  desc: "Open-Meteo daily precipitation exemptions in site timezones with safe manual review during ~5-day lag.",
                },
                {
                  icon: Bell,
                  title: "Notification Center",
                  desc: "In-app role notifications backed by decoupled best-effort email delivery and manual retry logs.",
                },
                {
                  icon: Eye,
                  title: "Client Progress Portal",
                  desc: "Displays only approved milestones and short-lived 120s signed evidence links scoped to the client.",
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <article
                    key={feat.title}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-canvas p-5"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-accent">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="font-headline text-sm font-bold text-ink">
                      {feat.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {feat.desc}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* 6. Security & Trust Section */}
        <section id="security" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
            <div className="max-w-2xl space-y-2 mb-8">
              <p className="text-xs font-semibold tracking-wider text-verified uppercase">
                Architecture &amp; Security Controls
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Designed around least privilege and tamper-resistant logs
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Lock,
                  title: "Private Evidence Storage",
                  detail:
                    "Submitted field images sit in a private Supabase Storage bucket served solely via short-lived 120s signed URLs.",
                },
                {
                  icon: Users,
                  title: "Project-Scoped RBAC & RLS",
                  detail:
                    "Every query enforces Supabase Row Level Security and server-verified project role membership.",
                },
                {
                  icon: Database,
                  title: "Append-Only Audit History",
                  detail:
                    "Database triggers protect milestone decisions and penalty overrides against silent edits or deletion.",
                },
                {
                  icon: ShieldCheck,
                  title: "Server-Side Verification",
                  detail:
                    "Client GPS distances, file digests, and penalty math are never trusted from the browser—always computed on the server.",
                },
              ].map((sec) => {
                const Icon = sec.icon;
                return (
                  <div
                    key={sec.title}
                    className="space-y-2 rounded-xl border border-border bg-canvas p-4"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--status-verified-bg)] text-verified">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-sm font-bold text-ink">{sec.title}</h3>
                    <p className="text-xs leading-relaxed text-ink-secondary">
                      {sec.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 7. Final CTA Section */}
        <section className="bg-navy text-on-navy">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center lg:px-8">
            <div className="max-w-xl space-y-2">
              <h2 className="font-headline text-2xl font-bold tracking-tight text-on-navy sm:text-3xl">
                Bring verifiable accountability to every construction milestone.
              </h2>
              <p className="text-sm leading-relaxed text-on-navy-surface sm:text-base">
                Create an account to set up a project workspace or sign in to
                your assigned Manager, Worker, or Client view.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/signup"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-surface px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-subtle"
              >
                <span>Create Account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-navy-border bg-navy-surface px-5 py-2.5 text-sm font-semibold text-on-navy transition-colors hover:bg-navy"
              >
                Sign In
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* 8. Footer */}
      <PublicFooter />
    </div>
  );
}
