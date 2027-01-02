"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  CloudRain,
  EyeOff,
  Fingerprint,
  Lock,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/public-shell";
import { cn } from "@/lib/utils/cn";
import {
  LandingCursorGlow,
  MagneticControl,
  RevealOnScroll,
  TiltCard,
  useLandingScrollFlag,
} from "./landing-effects";
import "./landing-theme.css";

type PreviewTab = "manager" | "worker" | "client";

type StatusTone = "verified" | "warning" | "info";

const previewModes: Record<
  PreviewTab,
  {
    label: string;
    mobileLabel: string;
    contextLabel: string;
    milestone: string;
    site: string;
    overlayLabel: string;
    overlayDetail: string;
    overlayDot: string;
    statusLabel: string;
    statusTone: StatusTone;
    signals: Array<{ label: string; value: string; tone: StatusTone }>;
  }
> = {
  manager: {
    label: "Manager Review",
    mobileLabel: "Manager",
    contextLabel: "Review Queue · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    overlayLabel: "Manager Queue",
    overlayDetail: "Awaiting sign-off",
    overlayDot: "bg-[#F4B740]",
    statusLabel: "Pending Manager Decision",
    statusTone: "warning",
    signals: [
      {
        label: "Location check",
        value: "Inside 150m site boundary",
        tone: "verified",
      },
      {
        label: "Photo check",
        value: "No exact duplicate match",
        tone: "verified",
      },
      {
        label: "Evidence link",
        value: "Private, sign-in required",
        tone: "info",
      },
    ],
  },
  worker: {
    label: "Worker Capture",
    mobileLabel: "Worker",
    contextLabel: "Field Flow · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    overlayLabel: "Field Capture",
    overlayDetail: "Live photo submitted",
    overlayDot: "bg-[#F4B740]",
    statusLabel: "Receipt Confirmed",
    statusTone: "info",
    signals: [
      {
        label: "Capture mode",
        value: "Live site camera photo",
        tone: "verified",
      },
      {
        label: "Site context",
        value: "Attached to milestone",
        tone: "verified",
      },
      {
        label: "Next step",
        value: "Awaiting Manager review",
        tone: "warning",
      },
    ],
  },
  client: {
    label: "Client Portal",
    mobileLabel: "Client",
    contextLabel: "Read-Only Portal · Illustrative Preview",
    milestone: "Mounting Rail Anchoring",
    site: "Sector B Commercial Solar",
    overlayLabel: "Client Portal",
    overlayDetail: "Approved view only",
    overlayDot: "bg-[#2DD4BF]",
    statusLabel: "Approved for Client",
    statusTone: "verified",
    signals: [
      {
        label: "Progress rule",
        value: "Approved milestones only",
        tone: "verified",
      },
      {
        label: "Photo access",
        value: "Private viewing link",
        tone: "info",
      },
      {
        label: "Internal notes",
        value: "Hidden by default",
        tone: "verified",
      },
    ],
  },
};

function badgeClasses(tone: StatusTone) {
  if (tone === "verified") {
    return "border-[var(--lt-teal-border)] bg-[var(--lt-teal-bg)] text-[var(--lt-teal-ink)]";
  }
  if (tone === "warning") {
    return "border-[var(--lt-amber-border)] bg-[var(--lt-amber-bg)] text-[var(--lt-amber-ink)]";
  }
  return "border-[#102A43]/20 bg-[#102A43]/8 text-[#102A43]";
}

function valueClasses(tone: StatusTone) {
  if (tone === "verified") return "text-[#0F766E]";
  if (tone === "warning") return "text-[#7A4E00]";
  return "text-[#102A43]";
}

const workflowStages = [
  {
    step: "01",
    flowCue: "Project Setup",
    title: "Set Up",
    desc: "Organize projects, sites, and milestones in one place.",
    image: "/images/workflow-set-up.webp",
    imageAlt:
      "Wide natural-daylight view of a commercial rooftop solar panel installation across an industrial site",
    accent: "amber" as const,
  },
  {
    step: "02",
    flowCue: "Field Evidence",
    title: "Capture",
    desc: "Capture and submit site evidence directly from the field.",
    image: "/images/workflow-capture.webp",
    imageAlt:
      "Field worker wearing a hard hat and safety vest holding a smartphone on a construction project site",
    accent: "amber" as const,
  },
  {
    step: "03",
    flowCue: "Manager Review",
    title: "Review",
    desc: "Review submitted evidence and make clear approval decisions.",
    image: "/images/workflow-review.webp",
    imageAlt:
      "Project engineers in safety helmets reviewing site plans and project details together on a laptop",
    accent: "teal" as const,
  },
  {
    step: "04",
    flowCue: "Client Visibility",
    title: "Share",
    desc: "Give clients a clear view of project progress and approved updates.",
    image: "/images/workflow-share.webp",
    imageAlt:
      "Client and project representative reviewing updates calmly on a laptop and tablet in a sunlit office",
    accent: "teal" as const,
  },
];

const capabilityItems = [
  {
    icon: MapPin,
    title: "Project-Based Photo Updates",
    desc: "Workers upload photos directly to the correct project and work location.",
    supporting: {
      icon: MapPin,
      text: "Every photo stays linked to its project.",
    },
  },
  {
    icon: Fingerprint,
    title: "Photo Checks Before Approval",
    desc: "The system checks for repeated or similar photos so Managers can review them before approval.",
    supporting: {
      icon: ShieldCheck,
      text: "Possible duplicate photos are flagged for review.",
    },
  },
  {
    icon: ClipboardCheck,
    title: "Clear Manager Decisions",
    desc: "Managers can approve or reject submitted work and record reasons or delay details.",
    supporting: {
      icon: CloudRain,
      text: "Weather information can also help Managers review delays.",
    },
  },
  {
    icon: Lock,
    title: "Simple Client Progress View",
    desc: "Clients can view approved project photos and progress without seeing private team discussions or pending work.",
    supporting: {
      icon: EyeOff,
      text: "Clients see approved updates only.",
    },
  },
];

const trustPillars = [
  {
    icon: Lock,
    title: "Private Project Photos",
    desc: "Project photos are protected and only shared with people who have permission to view them.",
  },
  {
    icon: Users,
    title: "The Right Access for Everyone",
    desc: "Managers, Workers, and Clients can only access the project information allowed for their role.",
  },
  {
    icon: ShieldCheck,
    title: "Clear Review History",
    desc: "Manager approvals and rejection reasons are saved so project decisions can be reviewed later.",
  },
];

const TAB_ORDER: PreviewTab[] = ["manager", "worker", "client"];

export function LandingPage() {
  const [activeTab, setActiveTab] = React.useState<PreviewTab>("manager");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const tablistRef = React.useRef<HTMLDivElement>(null);
  const tabRefs = React.useRef<Record<PreviewTab, HTMLButtonElement | null>>({
    manager: null,
    worker: null,
    client: null,
  });
  const [pillRect, setPillRect] = React.useState<{
    left: number;
    width: number;
  } | null>(null);
  const currentPreview = previewModes[activeTab];

  useLandingScrollFlag(rootRef);

  const syncTabIndicator = React.useCallback((tab: PreviewTab) => {
    const activeEl = tabRefs.current[tab];
    const trackEl = tablistRef.current;
    if (!activeEl || !trackEl) return;
    setPillRect({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
    });
  }, []);

  React.useEffect(() => {
    syncTabIndicator(activeTab);
    const trackEl = tablistRef.current;
    if (!trackEl || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      syncTabIndicator(activeTab);
    });
    observer.observe(trackEl);
    return () => observer.disconnect();
  }, [activeTab, syncTabIndicator]);

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    tab: PreviewTab
  ) => {
    const currentIndex = TAB_ORDER.indexOf(tab);
    let nextIndex = -1;

    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % TAB_ORDER.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TAB_ORDER.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const nextTab = TAB_ORDER[nextIndex];
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div
      id="top"
      ref={rootRef}
      data-scrolled="false"
      className="landing-theme flex min-h-screen flex-col"
    >
      <LandingCursorGlow />
      <PublicHeader />

      <main className="flex-1">
        {/* 1. Hero — Canvas ground, Navy identity, Amber CTA & tilted solar preview */}
        <section className="lt-hero-surface">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-16">
            {/* Copy & CTAs (immediately visible above the fold) */}
            <div className="flex flex-col gap-5 lg:col-span-5">
              <p className="inline-flex items-center gap-2 self-start rounded-full border border-[var(--lt-teal-border)] bg-[var(--lt-teal-bg)] px-3.5 py-1 text-xs font-semibold text-[var(--lt-teal-ink)] shadow-2xs">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#0F766E]"
                  aria-hidden="true"
                />
                <span>Construction &amp; solar project teams</span>
              </p>

              <h1 className="font-headline text-3xl leading-[1.13] font-bold tracking-tight text-[#102A43] sm:text-5xl sm:leading-[1.06]">
                Proof of work you can actually audit.
              </h1>

              <p className="max-w-lg text-base leading-relaxed text-[#334E68] sm:text-lg">
                Capture site photos against project milestones, review location
                and photo-check signals, and share only approved progress with
                clients.
              </p>

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                <MagneticControl maxDistance={5} className="w-full sm:w-auto">
                  <Link
                    href="/signup"
                    className="lt-btn-amber lt-btn-beam lt-btn-shimmer inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold sm:w-auto"
                  >
                    <span className="relative z-[2] inline-flex items-center gap-2">
                      <span>Get Started</span>
                      <ArrowRight
                        className="lt-btn-arrow h-4 w-4"
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </MagneticControl>
                <MagneticControl maxDistance={3} className="w-full sm:w-auto">
                  <Link
                    href="/#how-it-works"
                    className="lt-btn-outline lt-btn-glass-light inline-flex min-h-[48px] w-full items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold sm:w-auto"
                  >
                    <span className="relative z-[2]">See How It Works</span>
                  </Link>
                </MagneticControl>
              </div>

              <ul
                aria-label="Key workflow benefits"
                className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#D9E2EC] pt-4 text-xs font-semibold text-[#334E68]"
              >
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <span>Site-aware capture</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <span>Manager-led review</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <span>Approved client updates</span>
                </li>
              </ul>
            </div>

            {/* Integrated Hero Visual — 1 local WebP + interactive role preview */}
            <div id="preview" className="lg:col-span-7">
              <TiltCard maxTilt={2.6} className="rounded-2xl">
                <div className="lt-hero-preview overflow-hidden rounded-2xl">
                  {/* Single local WebP asset with live role overlay indicator */}
                  <div className="relative aspect-[3/2] w-full overflow-hidden bg-[#102A43]">
                    <Image
                      src="/images/hero-solar-site.webp"
                      alt="Two solar construction professionals in hard hats and high-visibility vests inspecting a commercial photovoltaic array on site"
                      width={1200}
                      height={800}
                      priority
                      fetchPriority="high"
                      sizes="(max-width: 1023px) calc(100vw - 32px), (max-width: 1279px) 56vw, 688px"
                      className="h-full w-full object-cover object-center"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#102A43]/85 via-[#102A43]/15 to-[#102A43]/28"
                    />

                    {/* Top site boundary pill */}
                    <div className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#102A43]/82 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs">
                      <span
                        className="relative flex h-2.5 w-2.5"
                        aria-hidden="true"
                      >
                        <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#5EEAD4]" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#0F766E] ring-2 ring-[#5EEAD4]/60" />
                      </span>
                      <span>Sector B Commercial Solar · 150m site boundary</span>
                    </div>

                    {/* Dynamic bottom role overlay badge synced with active tab */}
                    <div
                      key={`overlay-${activeTab}`}
                      className="lt-signal-swap absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#102A43]/84 px-3.5 py-2 text-xs text-white backdrop-blur-sm"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            currentPreview.overlayDot
                          )}
                          aria-hidden="true"
                        />
                        <span>{currentPreview.overlayLabel}</span>
                      </span>
                      <span className="telemetry text-xs text-[#D9E2EC]">
                        {currentPreview.overlayDetail}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Role Preview Panel */}
                  <div className="animate-fade-up border-t border-[#D9E2EC] bg-white p-4 sm:p-5">
                    <div className="flex flex-col gap-3 border-b border-[#E6EDF4] pb-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="telemetry text-xs font-medium text-[#52606D]">
                          {currentPreview.contextLabel}
                        </p>
                        <p className="mt-0.5 font-headline text-base font-bold text-[#102A43]">
                          {currentPreview.milestone}
                        </p>
                      </div>

                      <div
                        ref={tablistRef}
                        role="tablist"
                        aria-label="Preview workspace role"
                        className="lt-tablist relative grid w-full grid-cols-3 gap-1 rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] p-1 sm:inline-flex sm:w-auto sm:items-center"
                      >
                        {pillRect && (
                          <span
                            aria-hidden="true"
                            className="lt-tab-indicator pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-[#102A43]"
                            style={{
                              width: `${pillRect.width}px`,
                              transform: `translate3d(${pillRect.left}px, 0, 0)`,
                            }}
                          />
                        )}
                        {TAB_ORDER.map((tab) => {
                          const active = activeTab === tab;
                          const pillReady = Boolean(pillRect);
                          return (
                            <button
                              key={tab}
                              ref={(el) => {
                                tabRefs.current[tab] = el;
                              }}
                              id={`preview-tab-${tab}`}
                              type="button"
                              role="tab"
                              tabIndex={active ? 0 : -1}
                              aria-selected={active}
                              aria-controls="preview-tabpanel"
                              onClick={() => setActiveTab(tab)}
                              onKeyDown={(e) => handleTabKeyDown(e, tab)}
                              className={cn(
                                "lt-tab-btn relative z-[1] flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg px-2 py-1.5 text-center text-xs leading-tight font-semibold transition-colors duration-200 sm:min-h-[36px] sm:px-3 sm:whitespace-nowrap",
                                active
                                  ? pillReady
                                    ? "text-white"
                                    : "bg-[#102A43] text-white shadow-xs"
                                  : "text-[#334E68] hover:bg-white/75 hover:text-[#102A43]"
                              )}
                            >
                              <span className="sm:hidden">
                                {previewModes[tab].mobileLabel}
                              </span>
                              <span className="hidden sm:inline">
                                {previewModes[tab].label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      id="preview-tabpanel"
                      role="tabpanel"
                      aria-labelledby={`preview-tab-${activeTab}`}
                      className="mt-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334E68]">
                          <MapPin
                            className="h-3.5 w-3.5 text-[#0F766E]"
                            aria-hidden="true"
                          />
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

                      <div
                        key={`signals-${activeTab}`}
                        className="lt-signal-swap grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                      >
                        {currentPreview.signals.map((sig) => (
                          <div
                            key={sig.label}
                            className="rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] px-3 py-2.5 transition-colors hover:border-[#B4C6D8]"
                          >
                            <p className="text-xs font-medium text-[#52606D]">
                              {sig.label}
                            </p>
                            <p
                              className={cn(
                                "mt-0.5 text-xs font-semibold",
                                valueClasses(sig.tone)
                              )}
                            >
                              {sig.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </TiltCard>
            </div>
          </div>
        </section>

        {/* 2. Four-Stage Workflow Showcase */}
        <section
          id="how-it-works"
          className="lt-workflow-section border-b border-[#D9E2EC] bg-white"
        >
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
            <div id="solution" className="sr-only" aria-hidden="true" />
            <RevealOnScroll>
              <div className="max-w-2xl space-y-2.5">
                <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#0F766E] uppercase">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#F4B740]"
                    aria-hidden="true"
                  />
                  <span>How It Works</span>
                </p>
                <h2 className="font-headline text-2xl font-bold tracking-tight text-[#102A43] sm:text-3xl">
                  From Site Setup to Project Visibility
                </h2>
                <p className="text-sm leading-relaxed text-[#334E68] sm:text-base">
                  One connected workflow for organizing projects, capturing
                  evidence, reviewing progress, and keeping clients informed.
                </p>
              </div>
            </RevealOnScroll>

            <div className="relative mt-10">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-[26px] right-12 left-12 hidden h-px bg-gradient-to-r from-[#D9E2EC] via-[#F4B740]/70 to-[#0F766E]/60 lg:block"
              />
              <ol className="relative grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
              {workflowStages.map((stage, idx) => (
                <li
                  key={stage.step}
                  className="lt-workflow-item relative flex"
                  data-accent={stage.accent}
                >
                  <RevealOnScroll
                    delayMs={idx * 65}
                    className="flex w-full"
                  >
                    <article
                      className="lt-workflow-card flex h-full w-full flex-col overflow-hidden rounded-2xl"
                      data-accent={stage.accent}
                    >
                      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
                        <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[#102A43]">
                          <span
                            className="lt-workflow-step-badge inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-bold"
                            data-accent={stage.accent}
                          >
                            {stage.step}
                          </span>
                          <span>Stage {stage.step}</span>
                        </span>
                        <span className="text-[13px] font-medium text-[#52606D]">
                          {stage.flowCue}
                        </span>
                      </div>

                      <div className="lt-workflow-media mx-3 overflow-hidden rounded-xl border border-[#D9E2EC] bg-[#EAF0F6]">
                        <Image
                          src={stage.image}
                          alt={stage.imageAlt}
                          width={720}
                          height={504}
                          quality={75}
                          loading="lazy"
                          sizes="(max-width: 767px) calc(100vw - 56px), (max-width: 1023px) calc(50vw - 64px), 288px"
                          className="lt-workflow-img block aspect-[10/7] h-full w-full object-cover"
                        />
                      </div>

                      <div className="flex flex-1 flex-col px-5 pt-4 pb-5">
                        <h3 className="font-headline text-lg font-bold tracking-tight text-[#102A43]">
                          {stage.title}
                        </h3>
                        <p className="mt-1.5 text-sm leading-6 text-[#334E68]">
                          {stage.desc}
                        </p>
                      </div>
                    </article>
                  </RevealOnScroll>

                  {idx < workflowStages.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className="lt-workflow-connector pointer-events-none absolute top-[18px] -right-[18px] z-20 hidden h-4 w-4 items-center justify-center rounded-full border border-[#D9E2EC] bg-white text-[#52606D] shadow-2xs lg:flex"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </span>
                  ) : null}
                </li>
              ))}
              </ol>
            </div>
          </div>
        </section>

        {/* 3. Keep Every Project Update in One Place — Navy ground, Amber heading & highlights, White cards */}
        <section id="features" className="lt-cap-section">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
            <RevealOnScroll>
              <div className="max-w-2xl space-y-2.5">
                <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#F4B740] uppercase">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#F4B740]"
                    aria-hidden="true"
                  />
                  <span>Core Capabilities</span>
                </p>
                <h2 className="font-headline text-2xl font-bold tracking-tight text-[#F4B740] sm:text-3xl">
                  Keep Every Project Update in One Place
                </h2>
                <p className="text-sm leading-relaxed text-white sm:text-base">
                  Photos, work updates, review decisions, and client progress —
                  all organized by project stage.
                </p>
              </div>
            </RevealOnScroll>

            <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2">
              {capabilityItems.map((item, idx) => {
                const Icon = item.icon;
                const SupportIcon = item.supporting.icon;
                return (
                  <RevealOnScroll
                    key={item.title}
                    delayMs={idx * 65}
                    className="flex"
                  >
                    <article className="lt-cap-card flex h-full w-full flex-col gap-3 rounded-2xl p-6">
                      <span className="lt-cap-icon flex h-11 w-11 items-center justify-center rounded-xl">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <h3 className="mt-1 font-headline text-lg font-bold text-[#102A43]">
                        {item.title}
                      </h3>
                      <p className="text-sm leading-6 text-[#334E68]">
                        {item.desc}
                      </p>
                      <p className="mt-auto inline-flex items-center gap-2 border-t border-[#E6EDF4] pt-3.5 text-[13px] leading-5 font-medium text-[#334E68]">
                        <span
                          className="lt-cap-support-icon flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                          aria-hidden="true"
                        >
                          <SupportIcon className="h-3 w-3" />
                        </span>
                        <span>{item.supporting.text}</span>
                      </p>
                    </article>
                  </RevealOnScroll>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3b. Trust & Accountability — Original colors & visual design preserved; wording updated only */}
        <section className="bg-white">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
            <RevealOnScroll delayMs={80}>
              <div
                id="security"
                className="relative overflow-hidden rounded-2xl border border-[#D9E2EC] bg-[#F5F7FA] p-6 shadow-[var(--lt-shadow-card)] sm:p-8"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 left-0 h-1 bg-gradient-to-r from-[#102A43] via-[#0F766E] to-[#F4B740]"
                />
                <div className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
                  <div className="space-y-2.5 lg:col-span-4">
                    <p className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#0F766E] uppercase">
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[#F4B740]"
                        aria-hidden="true"
                      />
                      <span>Trust &amp; Accountability</span>
                    </p>
                    <h2 className="font-headline text-xl font-bold tracking-tight text-[#102A43] sm:text-2xl">
                      Every Update. Clear Records. Trusted Access.
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-8">
                    {trustPillars.map((pillar) => {
                      const Icon = pillar.icon;
                      return (
                        <div
                          key={pillar.title}
                          className="lt-card flex h-full flex-col gap-2 rounded-xl p-4"
                        >
                          <h3 className="inline-flex items-center gap-2 text-sm font-bold text-[#102A43]">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--lt-teal-bg)] text-[#0F766E]">
                              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                            <span>{pillar.title}</span>
                          </h3>
                          <p className="text-sm leading-relaxed text-[#334E68]">
                            {pillar.desc}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <p className="mt-6 border-t border-[#D9E2EC] pt-4 text-xs leading-relaxed text-[#52606D]">
                  Photo and location checks help identify possible issues, but
                  they cannot guarantee that work was completed or that someone
                  was physically present. Managers make the final decisions.
                </p>
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* 4. Final CTA — Always visible (never gated behind scroll reveal) */}
        <section className="lt-cta-band relative overflow-hidden text-white">
          <div className="relative z-10 mx-auto max-w-5xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
            <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
              <div className="max-w-xl space-y-2.5">
                <p className="telemetry text-xs font-semibold tracking-wider text-[#F4B740] uppercase">
                  Ready to get started
                </p>
                <h2 className="font-headline text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Bring clear accountability to every project.
                </h2>
                <p className="text-sm leading-relaxed text-[#D9E2EC] sm:text-base">
                  Create a private account for project access, or sign in to
                  your assigned Manager, Worker, or Client workspace.
                </p>
              </div>

              <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
                <Link
                  href="/signup"
                  className="lt-btn-amber lt-btn-shimmer inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
                >
                  <span className="relative z-[2] inline-flex items-center gap-2">
                    <span>Get Started</span>
                    <ArrowRight
                      className="lt-btn-arrow h-4 w-4"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
                <Link
                  href="/login"
                  className="lt-btn-navy-ghost inline-flex min-h-[48px] items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold"
                >
                  <span className="relative z-[2]">Sign In</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 5. Footer */}
      <PublicFooter />
    </div>
  );
}
