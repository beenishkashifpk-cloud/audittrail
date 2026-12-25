"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  Copy,
  Database,
  Eye,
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
    statusOneLabel: "Check Result: Needs Review",
    statusOneTone: "warning",
    statusTwoLabel: "Review: Pending Decision",
    statusTwoTone: "warning",
    metrics: [
      { label: "Site Distance", value: "18m / 100m radius", highlight: "verified" },
      { label: "Exact Duplicate Check", value: "No exact match", highlight: "verified" },
      { label: "Photo Similarity", value: "Similar angle · Review", highlight: "warning" },
    ],
    footnote:
      "Automated checks are supporting review signals; final approval or rejection always requires a Manager decision.",
  },
  worker: {
    label: "Worker Capture",
    barTitle: "Worker Field Flow · Illustrative Preview",
    milestone: "Inverter & Earthing Tie-In",
    site: "Site A-01 · Sector Roof",
    coords: "33.6844° N, 73.0479° E",
    statusOneLabel: "Location Lock: Inside Site",
    statusOneTone: "verified",
    statusTwoLabel: "Camera Ready",
    statusTwoTone: "info",
    metrics: [
      { label: "Location Accuracy", value: "±6.2m reported", highlight: "verified" },
      { label: "Photo Storage", value: "Private Evidence Vault", highlight: "info" },
      { label: "Receipt Confirmation", value: "Confirmed server receipt", highlight: "verified" },
    ],
    footnote:
      "Live browser camera capture links photo and site location directly to the assigned milestone.",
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
      { label: "Photo Access", value: "Protected private links", highlight: "info" },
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
                    Location Checks
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Server site radius
                  </p>
                </div>
                <div>
                  <p className="font-headline text-base font-bold text-ink sm:text-lg">
                    Reuse Alerts
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Exact &amp; similar photos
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
                          id={`preview-tab-${tab}`}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-controls="preview-tabpanel"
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

                <div
                  id="preview-tabpanel"
                  role="tabpanel"
                  aria-labelledby={`preview-tab-${activeTab}`}
                  className="grid grid-cols-1 gap-5 bg-canvas p-5 md:grid-cols-12"
                >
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
                        SITE BOUNDARY PREVIEW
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

        {/* 3 & 4. Merged How It Works + Core Platform Features */}
        <section id="how-it-works" className="border-t border-border bg-surface py-16">
          <div id="solution" className="sr-only" aria-hidden="true" />
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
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
                  desc: "Configures sites, allowed location boundaries, milestones, and crew assignments.",
                },
                {
                  step: "02",
                  icon: Smartphone,
                  title: "Worker submits photo",
                  desc: "Captures live site photography on mobile with GPS check-in coordinates and notes.",
                },
                {
                  step: "03",
                  icon: Fingerprint,
                  title: "System checks signals",
                  desc: "Checks site distance, exact duplicate photos, and visually similar angles.",
                },
                {
                  step: "04",
                  icon: CheckCircle2,
                  title: "Manager reviews queue",
                  desc: "Inspects private photo evidence and approves or rejects with a required reason.",
                },
                {
                  step: "05",
                  icon: Eye,
                  title: "Client tracks progress",
                  desc: "Views strictly manager-approved completion progress and verified photo galleries.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.step}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-canvas p-5 shadow-[var(--shadow-card)]"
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
          </div>
        </section>

        {/* 5. Solution & Capabilities Section (6 Focused Cards) */}
        <section id="features" className="border-y border-border bg-canvas">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2 mb-10">
              <p className="text-xs font-semibold tracking-wider text-verified uppercase">
                Solution &amp; Capabilities
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Automated verification signals paired with human manager review
              </h2>
              <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
                Every upload runs server-verified location, live camera, and
                duplicate photo checks before reaching a locked Manager queue.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: MapPin,
                  title: "Site Location Checks",
                  desc: "Verifies worker check-in coordinates on the server against each site's configured boundary radius and accuracy rules.",
                },
                {
                  icon: Camera,
                  title: "Live Camera Capture",
                  desc: "Captures fresh photos directly from the field browser camera into private storage without public links.",
                },
                {
                  icon: Fingerprint,
                  title: "Duplicate & Similar Photo Alerts",
                  desc: "Catches exact duplicate uploads automatically and flags visually similar angles for human manager inspection.",
                },
                {
                  icon: ClipboardCheck,
                  title: "Locked Manager Sign-Off",
                  desc: "Prevents conflicting simultaneous approvals, logs audit history, and sends clear rejection instructions for recaptures.",
                },
                {
                  icon: CloudRain,
                  title: "Weather Delay Tracking",
                  desc: "Accounts for local daily rainfall delays using Open-Meteo records with safe manual review during recent archive delays.",
                },
                {
                  icon: Users,
                  title: "Role-Based Client Portal",
                  desc: "Separate Manager, Worker, and read-only Client views reveal only manager-approved progress and verified photos.",
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <article
                    key={feat.title}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-canvas text-accent">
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
                Accountability &amp; Privacy
              </p>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Designed around least privilege and tamper-resistant logs
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Lock,
                  title: "Private Photo Storage",
                  detail:
                    "Field photographs stay in private storage and open only through time-limited authorized links.",
                },
                {
                  icon: Users,
                  title: "Project-Scoped Permissions",
                  detail:
                    "Every page and action verifies project membership and role permissions strictly on the server.",
                },
                {
                  icon: Database,
                  title: "Immutable Audit History",
                  detail:
                    "Status decisions, rejection reasons, and weather delay adjustments are preserved in append-only logs.",
                },
                {
                  icon: ShieldCheck,
                  title: "Server-Verified Checks",
                  detail:
                    "Location distances, photo reuse signals, and delay calculations run on the server—never trusted from the browser.",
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
