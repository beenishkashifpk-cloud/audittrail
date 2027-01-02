"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CloudRain,
  History,
  Info,
  RefreshCw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  ManagerActionButton,
  ManagerSlidingTabs,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import {
  EmptyState,
  Input,
  LocalDateTime,
  MetricCard,
  MilestoneStatusPill,
  Modal,
  Textarea,
} from "@/components/ui";
import {
  classifyManagerDecisionDisplay,
  formatDelayDayStatusLabel,
  formatNotificationActivityMessage,
  formatRecipientDisplayLabel,
  formatWeatherSourceLabel,
  formatWeatherVariableLabel,
  pluralize,
  sanitizeCustomerNotificationText,
} from "@/lib/domain/manager-labels";
import type {
  ManagerPenaltiesOverview,
  MilestoneWeatherCheckResponse,
  PenaltyOverviewItem,
} from "@/lib/server/penalties";
import { formatWorkerLocationLabel } from "@/lib/domain/worker-labels";
import type { LocationStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";

export interface PenaltiesClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  pendingReviewCount: number;
  initialOverview: ManagerPenaltiesOverview;
}

const MODEL_ESTIMATE_DISCLAIMER =
  "Weather data is a model estimate for the site area and supporting evidence, not an exact on-site measurement.";

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pen-${crypto.randomUUID()}`;
  }
  return `pen-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getWeatherDateInputValue(dueAtIso: string, timeZone: string): string {
  try {
    const dt = new Date(dueAtIso);
    if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(dt);
  } catch {
    return dueAtIso.slice(0, 10);
  }
}

function formatDistanceSummary(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return "GPS unavailable";
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function formatSubmissionStatusLabel(status: string): string {
  switch (status) {
    case "pending_review":
      return "Needs Review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "superseded":
      return "Replaced";
    default:
      return "Pending";
  }
}

function formatWeatherHistoryStatus(
  dataSource: string,
  fetchStatus: string
): { label: string; tone: "teal" | "amber" | "navy" } {
  if (fetchStatus === "pending_archive") {
    return { label: "Waiting for historical data", tone: "amber" };
  }
  if (fetchStatus !== "success") {
    return { label: "Weather Data Unavailable", tone: "amber" };
  }
  return dataSource === "era5_archive"
    ? { label: "Historical reanalysis", tone: "teal" }
    : { label: "Recent forecast estimate", tone: "navy" };
}

function formatEndpointTypeLabel(endpointKind: string): string {
  switch (endpointKind) {
    case "historical_archive":
      return "Historical data";
    case "recent_forecast":
      return "Recent forecast";
    case "upcoming_forecast":
    default:
      return "Forecast data";
  }
}

function formatCurrencyTotal(amount: number, currency: string | null): string {
  const formatted = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return currency ? `${currency} ${formatted}` : formatted;
}

function StatusPill({
  tone,
  children,
}: {
  tone: "navy" | "teal" | "amber" | "canvas";
  children: React.ReactNode;
}) {
  const classes =
    tone === "teal"
      ? "border-[#0F766E]/25 bg-[#0F766E]/10 text-[#0F766E]"
      : tone === "amber"
      ? "border-[#F4B740]/60 bg-[#F4B740]/20 text-[#102A43]"
      : tone === "navy"
      ? "border-[#102A43]/20 bg-[#102A43]/8 text-[#102A43]"
      : "border-[#D9E2EC] bg-[#F5F7FA] text-[#334E68]";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        classes
      )}
    >
      {children}
    </span>
  );
}

function QuietNotice({
  tone,
  title,
  children,
}: {
  tone: "navy" | "teal" | "amber";
  title: string;
  children: React.ReactNode;
}) {
  const borderBg =
    tone === "teal"
      ? "border-[#0F766E]/25 bg-[#0F766E]/6"
      : tone === "amber"
      ? "border-[#F4B740]/60 bg-[#F4B740]/12"
      : "border-[#D9E2EC] bg-[#FFFFFF]";
  const iconColor =
    tone === "teal"
      ? "text-[#0F766E]"
      : tone === "amber"
      ? "text-[#102A43]"
      : "text-[#102A43]";
  const Icon =
    tone === "teal"
      ? CheckCircle2
      : tone === "amber"
      ? AlertTriangle
      : Info;

  return (
    <div
      role={tone === "amber" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm text-[#102A43]",
        borderBg
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", iconColor)} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-xs font-semibold text-[#102A43]">{title}</p>
        <div className="text-xs leading-relaxed text-[#334E68]">{children}</div>
      </div>
    </div>
  );
}

function getAssessmentBadge(status: string | undefined, enforcementEnabled: boolean) {
  switch (status) {
    case "computed":
      return <StatusPill tone="navy">Calculated</StatusPill>;
    case "manual_review_required":
      return <StatusPill tone="amber">Awaiting Manager Review</StatusPill>;
    case "overridden":
      return enforcementEnabled ? (
        <StatusPill tone="teal">Amount Adjusted</StatusPill>
      ) : (
        <StatusPill tone="teal">Decision Recorded</StatusPill>
      );
    case "disabled_unconfirmed":
      return <StatusPill tone="navy">Weather Checked</StatusPill>;
    default:
      return (
        <StatusPill tone="canvas">
          {enforcementEnabled ? "Not checked yet" : "Ready for weather check"}
        </StatusPill>
      );
  }
}

function getDeliveryBadge(status: string) {
  switch (status) {
    case "sent":
      return <StatusPill tone="teal">Sent</StatusPill>;
    case "failed":
      return <StatusPill tone="amber">Not sent</StatusPill>;
    case "skipped_demo":
      return <StatusPill tone="canvas">In-app only</StatusPill>;
    default:
      return <StatusPill tone="amber">Pending</StatusPill>;
  }
}

export function PenaltiesClient({
  userName,
  userEmail,
  authorizedRoles,
  pendingReviewCount,
  initialOverview,
}: PenaltiesClientProps) {
  const router = useRouter();
  const [overview, setOverview] = React.useState(initialOverview);
  const [activeTab, setActiveTab] = React.useState<
    "assessments" | "weather" | "history" | "notifications"
  >("assessments");

  const [evaluating, setEvaluating] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [expandedMilestoneId, setExpandedMilestoneId] = React.useState<
    string | null
  >(null);
  const [retryingNotifId, setRetryingNotifId] = React.useState<string | null>(
    null
  );
  const [weatherDates, setWeatherDates] = React.useState<Record<string, string>>(
    () => {
      const init: Record<string, string> = {};
      for (const item of initialOverview.items) {
        init[item.milestoneId] = getWeatherDateInputValue(
          item.milestoneDueAt,
          item.siteTimezone
        );
      }
      return init;
    }
  );
  const [weatherCheckingId, setWeatherCheckingId] = React.useState<string | null>(
    null
  );
  const [weatherResults, setWeatherResults] = React.useState<
    Record<string, MilestoneWeatherCheckResponse>
  >({});
  const [weatherErrors, setWeatherErrors] = React.useState<Record<string, string>>(
    {}
  );

  const [overrideTarget, setOverrideTarget] =
    React.useState<PenaltyOverviewItem | null>(null);
  const [overrideAmountInput, setOverrideAmountInput] = React.useState("");
  const [overrideReasonInput, setOverrideReasonInput] = React.useState("");
  const [delayDecisionChoice, setDelayDecisionChoice] = React.useState<
    "accept_weather_delay" | "deny_weather_delay"
  >("accept_weather_delay");
  const [overrideSubmitting, setOverrideSubmitting] = React.useState(false);
  const [overrideError, setOverrideError] = React.useState<string | null>(null);

  const [feedback, setFeedback] = React.useState<{
    tone: "teal" | "amber" | "navy";
    title: string;
    message: string;
  } | null>(null);
  const { succeeded: overviewRefreshed, markSuccess: markOverviewRefreshed } =
    useTransientSuccess(1800);
  const { succeeded: evaluatedSuccess, markSuccess: markEvaluatedSuccess } =
    useTransientSuccess();
  const [weatherCheckedId, setWeatherCheckedId] = React.useState<string | null>(
    null
  );
  const weatherCheckedTimerRef = React.useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const markSiteWeatherChecked = React.useCallback((milestoneId: string) => {
    if (weatherCheckedTimerRef.current !== null) {
      clearTimeout(weatherCheckedTimerRef.current);
    }
    setWeatherCheckedId(milestoneId);
    weatherCheckedTimerRef.current = setTimeout(() => {
      weatherCheckedTimerRef.current = null;
      setWeatherCheckedId((prev) => (prev === milestoneId ? null : prev));
    }, 2000);
  }, []);

  React.useEffect(() => {
    return () => {
      if (weatherCheckedTimerRef.current !== null) {
        clearTimeout(weatherCheckedTimerRef.current);
      }
    };
  }, []);

  const requestSeqRef = React.useRef(0);
  const overrideIdemRef = React.useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);

  // Derive active project strictly from the loaded overview snapshot so counts,
  // tabs, dropdown selection, and Project Settings destination never mismatch.
  const activeProject =
    overview.projects.find((p) => p.id === overview.selectedProjectId) ??
    overview.projects[0];
  const effectiveProjectId = activeProject?.id ?? "";
  const enforcementEnabled = Boolean(
    activeProject?.policy.penalty_enforcement_enabled
  );
  const filteredItems = effectiveProjectId
    ? overview.items.filter((i) => i.projectId === effectiveProjectId)
    : overview.items;

  function syncUrlProject(projectId: string) {
    if (typeof window === "undefined" || !projectId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", projectId);
    window.history.replaceState(null, "", url.toString());
  }

  function getOverrideIdemKey(
    assessmentId: string,
    amount: string,
    reason: string
  ) {
    const fp = `${assessmentId}:${amount}:${reason.trim()}`;
    if (overrideIdemRef.current?.fingerprint === fp) {
      return overrideIdemRef.current.key;
    }
    const key = generateIdempotencyKey();
    overrideIdemRef.current = { fingerprint: fp, key };
    return key;
  }

  const refreshOverview = React.useCallback(
    async (projectFilter?: string, opts?: { switching?: boolean }) => {
      const seq = ++requestSeqRef.current;
      setRefreshing(true);
      if (opts?.switching) {
        setFeedback(null);
      }
      try {
        const qs = projectFilter
          ? `?projectId=${encodeURIComponent(projectFilter)}`
          : "";
        const res = await fetch(`/api/manager/penalties${qs}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (seq !== requestSeqRef.current) return;
        if (!res.ok || !json?.ok || !json.data) {
          setFeedback({
            tone: "amber",
            title: "Refresh Failed",
            message:
              json?.message ??
              "Could not refresh rainfall and delay records. Previously loaded values remain shown.",
          });
          return;
        }
        const nextOverview = json.data as ManagerPenaltiesOverview;
        setOverview(nextOverview);
        if (!opts?.switching) {
          markOverviewRefreshed();
        }
        setWeatherDates((prev) => {
          const next = { ...prev };
          for (const item of nextOverview.items) {
            if (!next[item.milestoneId]) {
              next[item.milestoneId] = getWeatherDateInputValue(
                item.milestoneDueAt,
                item.siteTimezone
              );
            }
          }
          return next;
        });
        if (opts?.switching) {
          setExpandedMilestoneId(null);
          setWeatherErrors({});
        }
        if (nextOverview.selectedProjectId) {
          syncUrlProject(nextOverview.selectedProjectId);
        }
      } catch {
        if (seq !== requestSeqRef.current) return;
        setFeedback({
          tone: "amber",
          title: "Network Error",
          message:
            "Unable to reach the server to refresh rainfall and delay records. Please try again.",
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setRefreshing(false);
        }
      }
    },
    [markOverviewRefreshed]
  );

  async function handleEvaluateProject(milestoneId?: string) {
    if (!effectiveProjectId || evaluating) return;
    setEvaluating(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/manager/penalties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          ...(milestoneId ? { milestoneId } : {}),
          preserveOverride: true,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "amber",
          title: "Weather Check Unavailable",
          message:
            json?.message ??
            "Could not update rainfall and delay records right now. Try again shortly.",
        });
        return;
      }

      const evaluated = json.data?.evaluatedCount ?? 0;
      const hasWeatherRules =
        Boolean(activeProject?.policy.rain_weather_variable) &&
        activeProject?.policy.rain_threshold_mm !== null &&
        activeProject?.policy.rain_threshold_mm !== undefined;

      setFeedback({
        tone: "teal",
        title: `Checked ${pluralize(evaluated, "milestone")}`,
        message: enforcementEnabled
          ? "Rainfall records and delay assessments were updated for this project."
          : hasWeatherRules
          ? "Rainfall records were checked for overdue dates. Late fees remain off and no charges were applied."
          : "Saved with late fees off. Set a rainfall threshold in Project Settings to compare daily rainfall against project rules.",
      });
      if (!milestoneId) {
        markEvaluatedSuccess();
      }
      await refreshOverview(effectiveProjectId);
      router.refresh();
    } catch {
      setFeedback({
        tone: "amber",
        title: "Connection problem",
        message: "Could not reach the weather check service. Please try again.",
      });
    } finally {
      setEvaluating(false);
    }
  }

  async function handleCheckSiteWeather(item: PenaltyOverviewItem) {
    if (weatherCheckingId) return;
    const selectedDate =
      weatherDates[item.milestoneId] ??
      getWeatherDateInputValue(item.milestoneDueAt, item.siteTimezone);
    setWeatherCheckingId(item.milestoneId);
    setWeatherErrors((prev) => {
      const next = { ...prev };
      delete next[item.milestoneId];
      return next;
    });
    try {
      const res = await fetch("/api/manager/penalties/weather-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: item.projectId,
          milestoneId: item.milestoneId,
          assessmentDate: selectedDate,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !json.data) {
        setWeatherErrors((prev) => ({
          ...prev,
          [item.milestoneId]:
            json?.message ?? "Weather data is unavailable right now.",
        }));
        return;
      }
      const data = json.data as MilestoneWeatherCheckResponse;
      setWeatherResults((prev) => ({ ...prev, [item.milestoneId]: data }));
      markSiteWeatherChecked(item.milestoneId);
      if (data.weather.persistedToHistory) {
        await refreshOverview(effectiveProjectId || undefined);
      }
    } catch {
      setWeatherErrors((prev) => ({
        ...prev,
        [item.milestoneId]:
          "Could not reach the weather lookup service. Please try again.",
      }));
    } finally {
      setWeatherCheckingId(null);
    }
  }

  function openOverrideModal(item: PenaltyOverviewItem) {
    if (!item.assessment) return;
    setOverrideTarget(item);
    setDelayDecisionChoice("accept_weather_delay");
    setOverrideAmountInput(
      item.enforcementEnabled
        ? String(
            item.assessment.override_amount ?? item.assessment.computed_amount ?? 0
          )
        : "0"
    );
    const cleanedExisting = (item.assessment.override_reason ?? "").replace(
      /^Weather delay (?:accepted|not accepted)[^:]*:\s*/i,
      ""
    );
    setOverrideReasonInput(cleanedExisting);
    setOverrideError(null);
  }

  async function handleConfirmOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideTarget?.assessment || overrideSubmitting) return;

    const isInformational = !overrideTarget.enforcementEnabled;
    const parsedAmount = isInformational ? 0 : Number(overrideAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setOverrideError("Enter a valid amount of 0 or higher.");
      return;
    }
    const rawReason = overrideReasonInput.trim();
    if (rawReason.length < 5) {
      setOverrideError(
        "Enter a short explanation (at least 5 characters) for this decision."
      );
      return;
    }
    const finalReason = isInformational
      ? `${
          delayDecisionChoice === "accept_weather_delay"
            ? "Weather delay accepted (no deduction)"
            : "Weather delay not accepted (informational review)"
        }: ${rawReason.replace(/^Weather delay (?:accepted|not accepted)[^:]*:\s*/i, "")}`
      : rawReason;

    setOverrideSubmitting(true);
    setOverrideError(null);
    try {
      const idemKey = getOverrideIdemKey(
        overrideTarget.assessment.id,
        String(parsedAmount),
        finalReason
      );
      const res = await fetch(
        `/api/manager/penalties/${overrideTarget.assessment.id}/override`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            overrideAmount: parsedAmount,
            overrideReason: finalReason,
            idempotencyKey: idemKey,
          }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setOverrideError(json?.message ?? "Decision could not be saved.");
        return;
      }

      setOverrideTarget(null);
      setFeedback({
        tone: "teal",
        title: json.replayed
          ? "Decision already saved"
          : isInformational
          ? delayDecisionChoice === "accept_weather_delay"
            ? "Weather Delay Accepted — No Deduction"
            : "Decision Recorded — No Deduction"
          : "Amount adjustment saved",
        message: isInformational
          ? `Saved your decision for ${overrideTarget.milestoneTitle} in Manager Decisions. No charge was applied.`
          : `Saved the adjusted amount and explanation for ${overrideTarget.milestoneTitle}.`,
      });
      await refreshOverview(effectiveProjectId || undefined);
      router.refresh();
    } catch {
      setOverrideError("Connection error while saving. Please try again.");
    } finally {
      setOverrideSubmitting(false);
    }
  }

  async function handleRetryNotification(notificationId: string) {
    if (retryingNotifId || !overview.emailDeliveryConfigured) return;
    setRetryingNotifId(notificationId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/manager/notifications/${notificationId}/retry`,
        { method: "POST" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "amber",
          title: "Email not sent",
          message:
            sanitizeCustomerNotificationText(json?.message) ??
            "Could not send this email update right now.",
        });
        return;
      }

      setFeedback({
        tone: json.data?.deliveryStatus === "sent" ? "teal" : "amber",
        title:
          json.data?.deliveryStatus === "sent"
            ? "Email sent"
            : "Email not sent",
        message:
          json.data?.deliveryStatus === "sent"
            ? "The update was delivered by email."
            : "The email could not be delivered. Your team can still see updates in AuditTrail.",
      });
      await refreshOverview(effectiveProjectId || undefined);
    } catch {
      setFeedback({
        tone: "amber",
        title: "Connection problem",
        message: "Could not reach the email delivery service. Please try again.",
      });
    } finally {
      setRetryingNotifId(null);
    }
  }

  const weatherChecksValue = overview.loadErrors.weather
    ? "—"
    : overview.counts.weatherChecksCompleted ?? 0;
  const lateFeeValue = enforcementEnabled
    ? overview.counts.totalEffectiveAmount !== null
      ? formatCurrencyTotal(
          overview.counts.totalEffectiveAmount,
          overview.counts.primaryCurrency
        )
      : "ON"
    : "OFF";
  const lateFeeSubtext = enforcementEnabled
    ? overview.counts.chargeableDaysTotal > 0
      ? `${pluralize(overview.counts.chargeableDaysTotal, "late day")} counted`
      : "No late charges recorded"
    : "No automatic charges will be applied";

  const hasFailedEmails =
    overview.emailDeliveryConfigured && overview.counts.failedEmails > 0;

  return (
    <ManagerShell
      pageTitle="Delays & Weather"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <ManagerActionButton
          size="sm"
          tone="glass"
          aria-label="Refresh Data"
          loading={refreshing}
          loadingLabel="Refreshing..."
          succeeded={overviewRefreshed}
          successLabel="Updated"
          onClick={() => void refreshOverview(effectiveProjectId || undefined)}
          className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3"
        >
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Refresh Data</span>
        </ManagerActionButton>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Page context strip */}
        <section
          aria-label="Delays and Weather overview"
          className="manager-context-strip flex flex-wrap items-center justify-between gap-2.5 px-4 py-3"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[#334E68]">
            <h2 className="font-headline text-sm font-bold text-[#102A43]">
              Delays &amp; Weather
            </h2>
            <span className="hidden text-[#94A3B8] sm:inline" aria-hidden="true">
              ·
            </span>
            <p className="text-sm text-[#486581]">
              Review rainfall information and understand whether weather may have
              affected project work.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#334E68]">
            <CloudRain className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
            Open-Meteo estimates
          </span>
        </section>

        {/* Four Calm Summary Cards */}
        <section
          aria-label="Project weather and delay summary"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <MetricCard
            label="Weather Checks"
            value={weatherChecksValue}
            subtext={
              overview.loadErrors.weather
                ? "Unable to load right now"
                : "Checks completed for this project"
            }
            tone={overview.loadErrors.weather ? "warning" : "default"}
            icon={<CloudRain className="h-4 w-4" />}
            className="manager-kpi-accent-navy flex h-full flex-col justify-between border-[#CBD5E1] border-t-[3px] bg-white"
          />
          <MetricCard
            label="Weather-Related Delay Days"
            value={overview.counts.totalRainExemptDays}
            subtext="Days accepted under project weather rules"
            tone={overview.counts.totalRainExemptDays > 0 ? "verified" : "default"}
            icon={<CheckCircle2 className="h-4 w-4" />}
            className="manager-kpi-accent-teal flex h-full flex-col justify-between border-[#CBD5E1] border-t-[3px] bg-white"
          />
          <MetricCard
            label="Awaiting Review"
            value={overview.counts.manualReviewRequired}
            subtext="Weather assessments needing your decision"
            tone={overview.counts.manualReviewRequired > 0 ? "warning" : "default"}
            icon={<AlertTriangle className="h-4 w-4" />}
            className={cn(
              "flex h-full flex-col justify-between border-t-[3px] bg-white",
              overview.counts.manualReviewRequired > 0
                ? "manager-kpi-accent-amber border-[#F4B740]"
                : "manager-kpi-accent-neutral border-[#CBD5E1]"
            )}
          />
          <MetricCard
            label="Late-Fee Status"
            value={lateFeeValue}
            subtext={lateFeeSubtext}
            tone={enforcementEnabled ? "verified" : "default"}
            icon={<Scale className="h-4 w-4" />}
            className={cn(
              "flex h-full flex-col justify-between border-t-[3px] bg-white",
              enforcementEnabled
                ? "manager-kpi-accent-teal border-[#CBD5E1]"
                : "manager-kpi-accent-neutral border-[#CBD5E1]"
            )}
          />
        </section>

        {hasFailedEmails && (
          <QuietNotice tone="amber" title="Some email updates were not sent">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {pluralize(overview.counts.failedEmails, "email update")} could
                not be delivered. Open Notifications to review status.
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("notifications")}
                className="-mx-1.5 manager-btn-tertiary min-h-[32px] px-2 text-xs font-semibold text-[#102A43] underline hover:bg-[#FEF6DF] hover:no-underline cursor-pointer"
              >
                View Notifications
              </button>
            </div>
          </QuietNotice>
        )}

        {/* Project Selector & Primary Action */}
        <section className="manager-section-panel space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
              <div className="min-w-[240px] flex-1 sm:min-w-[290px] sm:max-w-md">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="penalty-project-select"
                    className="text-xs font-bold tracking-[0.02em] text-[#102A43] uppercase"
                  >
                    Project
                  </label>
                  {activeProject && enforcementEnabled && (
                    <StatusPill tone="teal">Late fees on</StatusPill>
                  )}
                </div>
                <select
                  id="penalty-project-select"
                  value={effectiveProjectId}
                  disabled={refreshing || overview.projects.length === 0}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!next) return;
                    void refreshOverview(next, { switching: true });
                  }}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-sm font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none disabled:opacity-60"
                >
                  {overview.projects.length === 0 ? (
                    <option value="">No configured projects yet</option>
                  ) : (
                    overview.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1 sm:pt-[24px]">
                <ManagerActionButton
                  size="md"
                  tone="navy"
                  shimmer
                  magnetic
                  loading={evaluating}
                  loadingLabel="Checking Weather..."
                  succeeded={evaluatedSuccess}
                  successLabel="Weather Checked"
                  disabled={!effectiveProjectId || refreshing}
                  onClick={() => void handleEvaluateProject()}
                  className="min-h-[40px] self-start whitespace-nowrap"
                >
                  <CloudRain className="h-4 w-4" aria-hidden="true" />
                  <span>Check Weather</span>
                </ManagerActionButton>
                <p className="text-xs text-[#486581]">
                  Check rainfall across recent overdue dates for this
                  project&apos;s sites.
                </p>
              </div>
            </div>

            {effectiveProjectId && (
              <Link
                href={`/manager/projects/${effectiveProjectId}#settings`}
                className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[40px] shrink-0 items-center gap-1.5 self-start rounded-lg px-3.5 text-xs font-semibold text-[#102A43] whitespace-nowrap md:mt-[24px]"
              >
                <span>Project Settings</span>
                <ArrowRight
                  className="manager-arrow-right h-3.5 w-3.5"
                  aria-hidden="true"
                />
              </Link>
            )}
          </div>

          {activeProject && !enforcementEnabled && (
            <QuietNotice tone="navy" title="Late Fees Are Off">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  You can still check rainfall and record weather-related
                  decisions. No charges will be applied to this project.
                </span>
                <Link
                  href={`/manager/projects/${activeProject.id}#settings`}
                  className="-mx-1.5 manager-btn-tertiary min-h-[32px] px-1.5 text-xs font-semibold text-[#0F766E] underline hover:bg-[#E6F4F2]/70 hover:no-underline whitespace-nowrap"
                >
                  Manage in Project Settings
                </Link>
              </div>
            </QuietNotice>
          )}
        </section>

        {feedback && (
          <QuietNotice tone={feedback.tone} title={feedback.title}>
            {feedback.message}
          </QuietNotice>
        )}

        {/* Section Tabs */}
        <div className="border-b border-[#D9E2EC] pb-3">
          <ManagerSlidingTabs
            ariaLabel="Delays and weather sections"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              {
                value: "assessments",
                label: `Delay Assessments (${filteredItems.length})`,
              },
              {
                value: "weather",
                label: `Weather History (${
                  overview.loadErrors.weather ? "—" : overview.weatherRecords.length
                })`,
              },
              {
                value: "history",
                label: `Manager Decisions (${
                  overview.loadErrors.history ? "—" : overview.history.length
                })`,
              },
              {
                value: "notifications",
                label: `Notifications (${
                  overview.loadErrors.notifications
                    ? "—"
                    : overview.notifications.length
                })`,
                badge: hasFailedEmails ? overview.counts.failedEmails : 0,
              },
            ]}
          />
        </div>

        {/* Loading indicator during project switch */}
        {refreshing && (
          <p className="text-xs font-medium text-[#52677D]" role="status">
            Updating project records…
          </p>
        )}

        {/* TAB 1: Delay Assessments */}
        {activeTab === "assessments" &&
          (filteredItems.length === 0 ? (
            <EmptyState
              icon={<Scale className="h-5 w-5" />}
              title="No milestones to review yet"
              description="Add a site and milestone in Project Settings to start checking rainfall for this project."
            />
          ) : (
            <div className="space-y-4">
              {filteredItems.map((item) => {
                const a = item.assessment;
                const expanded = expandedMilestoneId === item.milestoneId;
                const assessmentDecision = a
                  ? classifyManagerDecisionDisplay({
                      eventType: a.status === "overridden" ? "overridden" : "evaluated",
                      reason: a.override_reason,
                      newAmount: a.override_amount ?? a.computed_amount,
                      enforcementEnabled: item.enforcementEnabled,
                    })
                  : null;
                const effectiveAmount =
                  item.enforcementEnabled && a
                    ? a.override_amount ?? a.computed_amount
                    : null;

                return (
                  <article
                    key={item.milestoneId}
                    className={cn(
                      "manager-project-card space-y-4 border-t-[3px] p-4 sm:p-5",
                      a?.status === "manual_review_required"
                        ? "border-t-[#F4B740]"
                        : a?.status === "overridden"
                        ? "border-t-[#0F766E]"
                        : "border-t-[#102A43]"
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-headline text-base font-bold text-[#102A43]">
                            {item.milestoneTitle}
                          </h3>
                          <MilestoneStatusPill status={item.milestoneStatus} />
                          {getAssessmentBadge(a?.status, item.enforcementEnabled)}
                        </div>
                        <p className="text-xs text-[#486581]">
                          {item.siteName} · Time zone:{" "}
                          <span className="telemetry">{item.siteTimezone}</span> ·
                          Due{" "}
                          <LocalDateTime
                            iso={item.milestoneDueAt}
                            variant="dateTime"
                            timeZone={item.siteTimezone}
                            className="telemetry"
                          />
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {effectiveAmount !== null && (
                          <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-right">
                            <p className="text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                              {a?.status === "overridden"
                                ? "Adjusted Amount"
                                : "Late-Fee Amount"}
                            </p>
                            <p className="telemetry text-sm font-bold text-[#102A43]">
                              {formatCurrencyTotal(
                                effectiveAmount,
                                a?.currency_snapshot ?? null
                              )}
                            </p>
                          </div>
                        )}
                        <ManagerActionButton
                          size="sm"
                          tone="glass"
                          shimmer
                          loading={evaluating}
                          loadingLabel="Updating..."
                          onClick={() =>
                            void handleEvaluateProject(item.milestoneId)
                          }
                          className="min-h-[38px]"
                        >
                          Update Assessment
                        </ManagerActionButton>
                        {a && (
                          <ManagerActionButton
                            size="sm"
                            tone={item.enforcementEnabled ? "glass" : "teal"}
                            shimmer
                            onClick={() => openOverrideModal(item)}
                            className="min-h-[38px]"
                          >
                            {item.enforcementEnabled
                              ? "Adjust Amount"
                              : a.status === "overridden"
                              ? "Update Decision"
                              : "Record Decision"}
                          </ManagerActionButton>
                        )}
                      </div>
                    </div>

                    {/* Context Summary */}
                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="text-[#52677D]">Assigned Worker</p>
                        <p className="mt-0.5 font-semibold text-[#102A43]">
                          {item.assignedWorkers.length > 0
                            ? item.assignedWorkers.map((w) => w.fullName).join(", ")
                            : "Unassigned"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#52677D]">Project Rainfall Threshold</p>
                        <p className="telemetry mt-0.5 font-semibold text-[#102A43]">
                          {item.rainThresholdMm !== null && item.rainWeatherVariable
                            ? `${item.rainThresholdMm} mm/day · ${formatWeatherVariableLabel(
                                item.rainWeatherVariable
                              )}`
                            : "Not set"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#52677D]">Grace Window</p>
                        <p className="telemetry mt-0.5 font-semibold text-[#102A43]">
                          {item.gracePeriodHours !== null
                            ? `${item.gracePeriodHours} hours`
                            : "Not set"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#486581]">Photo Review (Separate)</p>
                        {item.latestSubmission ? (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/manager/reviews/${item.latestSubmission.id}`}
                              className="font-semibold text-[#0F766E] hover:underline"
                            >
                              Upload #{item.latestSubmission.attemptNumber} (
                              {formatSubmissionStatusLabel(
                                item.latestSubmission.reviewStatus
                              )}
                              )
                            </Link>
                            <span className="text-[#486581]">
                              ·{" "}
                              {formatWorkerLocationLabel(
                                item.latestSubmission.locationStatus as LocationStatus
                              )}
                              {item.latestSubmission.distanceFromSiteMeters !==
                                null &&
                                ` (${formatDistanceSummary(
                                  item.latestSubmission.distanceFromSiteMeters
                                )})`}
                            </span>
                          </div>
                        ) : (
                          <p className="mt-0.5 text-[#334E68]">
                            No photo submitted yet
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Site Weather Check */}
                    <div className="space-y-3 rounded-lg border border-[#D9E2EC] bg-white p-3.5 text-xs sm:p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-[#102A43]">
                            Site Weather Check
                          </p>
                          <p className="text-xs text-[#52677D]">
                            Get rainfall information for {item.siteName} and a
                            selected date. Photo approval and weather decisions
                            stay separate.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-end gap-2">
                          <div>
                            <label
                              htmlFor={`weather-date-${item.milestoneId}`}
                              className="mb-1 block font-medium text-[#334E68]"
                            >
                              Date
                            </label>
                            <input
                              id={`weather-date-${item.milestoneId}`}
                              type="date"
                              value={
                                weatherDates[item.milestoneId] ??
                                getWeatherDateInputValue(
                                  item.milestoneDueAt,
                                  item.siteTimezone
                                )
                              }
                              onChange={(e) =>
                                setWeatherDates((prev) => ({
                                  ...prev,
                                  [item.milestoneId]: e.target.value,
                                }))
                              }
                              className="telemetry h-10 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] px-2.5 text-xs text-[#102A43] focus:border-[#102A43] focus:outline-none"
                            />
                          </div>
                          <ManagerActionButton
                            size="sm"
                            tone="amber"
                            shimmer
                            loading={weatherCheckingId === item.milestoneId}
                            loadingLabel="Checking..."
                            succeeded={weatherCheckedId === item.milestoneId}
                            successLabel="Weather Checked"
                            disabled={Boolean(
                              weatherCheckingId &&
                                weatherCheckingId !== item.milestoneId
                            )}
                            onClick={() => void handleCheckSiteWeather(item)}
                            className="h-10 min-h-[40px] whitespace-nowrap"
                          >
                            <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Check Weather</span>
                          </ManagerActionButton>
                        </div>
                      </div>

                      {weatherErrors[item.milestoneId] && (
                        <QuietNotice tone="amber" title="Weather Data Unavailable">
                          {weatherErrors[item.milestoneId]} Unavailable data is
                          never counted as zero rainfall.
                        </QuietNotice>
                      )}

                      {weatherResults[item.milestoneId] &&
                        (() => {
                          const wr = weatherResults[item.milestoneId];
                          const w = wr.weather;
                          const stateMeta =
                            wr.comparisonState === "threshold_exceeded"
                              ? {
                                  tone: "amber" as const,
                                  label: "Rainfall Above Threshold",
                                }
                              : wr.comparisonState === "below_threshold"
                              ? {
                                  tone: "teal" as const,
                                  label: "Rainfall Below Threshold",
                                }
                              : wr.comparisonState === "unconfigured"
                              ? {
                                  tone: "canvas" as const,
                                  label: "Threshold Not Set",
                                }
                              : {
                                  tone: "amber" as const,
                                  label: "Weather Data Unavailable",
                                };

                          return (
                            <div className="space-y-3 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <StatusPill tone={stateMeta.tone}>
                                    {stateMeta.label}
                                  </StatusPill>
                                  <StatusPill tone="navy">
                                    Awaiting Manager Review
                                  </StatusPill>
                                  <StatusPill
                                    tone={
                                      w.endpointKind === "historical_archive"
                                        ? "teal"
                                        : "canvas"
                                    }
                                  >
                                    {formatEndpointTypeLabel(w.endpointKind)}
                                  </StatusPill>
                                </div>
                                <span className="telemetry text-[#52677D]">
                                  Retrieved{" "}
                                  <LocalDateTime
                                    iso={w.retrievedAt}
                                    variant="dateTime"
                                  />
                                </span>
                              </div>

                              {w.fetchStatus === "success" &&
                              w.rainfallMm !== null ? (
                                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                  <div className="rounded-lg border border-[#D9E2EC] bg-white px-3 py-2">
                                    <p className="text-[#52677D]">Date</p>
                                    <p className="telemetry mt-0.5 text-sm font-bold text-[#102A43]">
                                      {w.localDate}
                                    </p>
                                  </div>
                                  <div className="rounded-lg border border-[#D9E2EC] bg-white px-3 py-2">
                                    <p className="text-[#52677D]">Rainfall</p>
                                    <p className="telemetry mt-0.5 text-sm font-bold text-[#102A43]">
                                      {w.rainfallMm} mm
                                    </p>
                                  </div>
                                  <div className="rounded-lg border border-[#D9E2EC] bg-white px-3 py-2">
                                    <p className="text-[#52677D]">
                                      Project Threshold
                                    </p>
                                    <p className="telemetry mt-0.5 text-sm font-bold text-[#102A43]">
                                      {wr.configuredThresholdMm !== null
                                        ? `${wr.configuredThresholdMm} mm/day`
                                        : "Not set"}
                                    </p>
                                  </div>
                                  <div className="rounded-lg border border-[#D9E2EC] bg-white px-3 py-2">
                                    <p className="text-[#52677D]">
                                      Precipitation Hours
                                    </p>
                                    <p className="telemetry mt-0.5 text-sm font-bold text-[#102A43]">
                                      {w.precipitationHours !== null
                                        ? `${w.precipitationHours} hours`
                                        : "Not reported"}
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <QuietNotice
                                  tone="amber"
                                  title="Weather Data Unavailable"
                                >
                                  {w.errorMessage ??
                                    "Weather data could not be retrieved for this date."}{" "}
                                  Unavailable data is never counted as zero
                                  rainfall.
                                </QuietNotice>
                              )}

                              <div className="space-y-1 text-[#334E68]">
                                <p>
                                  <strong>Site:</strong> {w.siteName} ·{" "}
                                  <strong>Source:</strong> {w.datasetLabel} (
                                  <span className="telemetry">{w.apiHost}</span>
                                  {w.gridLatitude !== null &&
                                  w.gridLongitude !== null
                                    ? `, grid ${w.gridLatitude.toFixed(
                                        4
                                      )}, ${w.gridLongitude.toFixed(4)}`
                                    : ""}
                                  {w.elevation !== null
                                    ? `, elev. ${w.elevation} m`
                                    : ""}
                                  ) ·{" "}
                                  {w.persistedToHistory
                                    ? "Saved to Weather History."
                                    : "Preview forecast (not saved to Weather History)."}
                                </p>
                                <p className="text-[#52677D]">
                                  {MODEL_ESTIMATE_DISCLAIMER}
                                </p>
                                {wr.comparisonState === "threshold_exceeded" && (
                                  <p className="font-medium text-[#102A43]">
                                    This rainfall exceeded the project threshold.
                                    Review whether weather affected work before
                                    recording a decision.
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                    </div>

                    {/* Recorded assessment summary days */}
                    {a && (
                      <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-4">
                        <div className="rounded-md border border-[#E6ECF2] bg-white px-3 py-2">
                          <span className="font-medium text-[#486581]">
                            Late Days
                          </span>
                          <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-[#102A43]">
                            {a.total_late_days}
                          </p>
                        </div>
                        <div className="rounded-md border border-[#E6ECF2] bg-white px-3 py-2">
                          <span className="font-medium text-[#486581]">
                            Weather-Related Delay Days
                          </span>
                          <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-[#0F766E]">
                            {a.rain_exempt_days}
                          </p>
                        </div>
                        <div className="rounded-md border border-[#E6ECF2] bg-white px-3 py-2">
                          <span className="font-medium text-[#486581]">
                            Awaiting Review
                          </span>
                          <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-[#102A43]">
                            {a.manual_review_days}
                          </p>
                        </div>
                        <div className="rounded-md border border-[#E6ECF2] bg-white px-3 py-2">
                          <span className="font-medium text-[#486581]">
                            Counted as Chargeable
                          </span>
                          <p className="mt-0.5 font-headline text-base font-bold tabular-nums text-[#102A43]">
                            {a.chargeable_days}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Recorded Manager Decision callout */}
                    {a?.status === "overridden" &&
                      a.override_reason &&
                      assessmentDecision && (
                        <QuietNotice
                          tone={assessmentDecision.tone === "verified" ? "teal" : "navy"}
                          title={assessmentDecision.label}
                        >
                          <p>
                            Recorded by{" "}
                            <strong>{item.overriddenByName ?? "Project Manager"}</strong>
                            {assessmentDecision.weatherDate
                              ? ` · Date: ${assessmentDecision.weatherDate}`
                              : ""}
                            {assessmentDecision.rainfallText
                              ? ` · Rainfall: ${assessmentDecision.rainfallText}`
                              : ""}
                            {assessmentDecision.thresholdText
                              ? ` · Threshold: ${assessmentDecision.thresholdText}`
                              : ""}
                          </p>
                          <p className="mt-0.5">
                            {assessmentDecision.explanation ?? a.override_reason}
                          </p>
                        </QuietNotice>
                      )}

                    {a && a.breakdown.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMilestoneId(
                              expanded ? null : item.milestoneId
                            )
                          }
                          className="-mx-2 manager-btn-tertiary min-h-[36px] px-2 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/70 hover:underline cursor-pointer"
                        >
                          {expanded
                            ? "Hide daily details"
                            : `View daily details (${pluralize(
                                a.breakdown.length,
                                "day"
                              )})`}
                        </button>

                        {expanded && (
                          <div className="mt-2 overflow-x-auto rounded-lg border border-[#D9E2EC]">
                            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                              <thead className="border-b border-[#D9E2EC] bg-[#F5F7FA]">
                                <tr>
                                  <th className="px-3 py-2 font-semibold text-[#334E68]">
                                    Date
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-[#334E68]">
                                    Status
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-[#334E68]">
                                    Rainfall
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-[#334E68]">
                                    Data Type
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-[#334E68]">
                                    Notes
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#D9E2EC] bg-white">
                                {a.breakdown.map((day) => (
                                  <tr key={day.localDate}>
                                    <td className="telemetry px-3 py-2 font-semibold text-[#102A43]">
                                      {day.localDate}
                                    </td>
                                    <td className="px-3 py-2">
                                      <StatusPill
                                        tone={
                                          day.dayStatus === "rain_exempt"
                                            ? "teal"
                                            : day.dayStatus === "manual_review"
                                            ? "amber"
                                            : "canvas"
                                        }
                                      >
                                        {formatDelayDayStatusLabel(day.dayStatus)}
                                      </StatusPill>
                                    </td>
                                    <td className="telemetry px-3 py-2 text-[#102A43]">
                                      {day.rainfallMm !== null
                                        ? `${day.rainfallMm} mm`
                                        : "Weather Data Unavailable"}
                                    </td>
                                    <td className="px-3 py-2 text-[#52677D]">
                                      {formatWeatherSourceLabel(day.dataSource)}
                                    </td>
                                    <td className="px-3 py-2 text-[#334E68]">
                                      {day.reason}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ))}

        {/* TAB 2: Weather History */}
        {activeTab === "weather" && (
          <div className="space-y-3">
            <p className="text-xs text-[#52677D]">
              Rainfall data by{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#0F766E] underline"
              >
                Open-Meteo
              </a>{" "}
              (CC BY 4.0). {MODEL_ESTIMATE_DISCLAIMER}
            </p>
            {overview.loadErrors.weather ? (
              <QuietNotice tone="amber" title="Could not load Weather History">
                {overview.loadErrors.weather}
              </QuietNotice>
            ) : overview.weatherRecords.length === 0 ? (
              <EmptyState
                icon={<CloudRain className="h-5 w-5" />}
                title="No saved weather history for this project yet"
                description="Choose a past date inside Delay Assessments and select Check Weather to retrieve historical rainfall data for this project."
              />
            ) : (
              <div className="space-y-4">
                {(() => {
                  const chartRows = [...overview.weatherRecords]
                    .filter((w) => w.fetch_status === "success" && w.rainfall_mm !== null)
                    .sort((a, b) => a.local_date.localeCompare(b.local_date));
                  if (chartRows.length === 0) return null;
                  const threshold = activeProject?.policy.rain_threshold_mm ?? null;
                  const maxVal = Math.max(
                    ...chartRows.map((r) => r.rainfall_mm ?? 0),
                    threshold ?? 0,
                    1
                  );
                  const scaleMax = Math.ceil(maxVal * 1.15);
                  const thresholdPct =
                    threshold !== null
                      ? Math.min(100, Math.round((threshold / scaleMax) * 100))
                      : null;

                  return (
                    <section
                      aria-label="Daily rainfall chart"
                      className="rounded-xl border border-[#D9E2EC] bg-white p-4 shadow-[var(--shadow-card)] sm:p-5"
                    >
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-headline text-sm font-semibold text-[#102A43]">
                            Daily Rainfall vs. Project Threshold
                          </h3>
                          <p className="text-xs text-[#52677D]">
                            Recorded Open-Meteo rainfall estimates for this project.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#334E68]">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-xs bg-[#0F766E]" aria-hidden="true" />
                            Below threshold
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-xs bg-[#F4B740]" aria-hidden="true" />
                            At or above threshold
                          </span>
                          {threshold !== null && (
                            <span className="telemetry font-semibold text-[#102A43]">
                              Limit: {threshold} mm/day
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto pb-1">
                        <div className="min-w-[260px] px-2 pt-7">
                          <div className="relative flex h-36 items-end gap-4 border-b border-[#D9E2EC]">
                            {thresholdPct !== null && (
                              <div
                                style={{ bottom: `${thresholdPct}%` }}
                                className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-[#102A43]/60"
                                aria-hidden="true"
                              />
                            )}
                            {chartRows.map((row) => {
                              const val = row.rainfall_mm ?? 0;
                              const pct = Math.max(
                                val > 0 ? 4 : 2,
                                Number(((val / scaleMax) * 100).toFixed(2))
                              );
                              const isAbove = threshold !== null && val >= threshold;
                              return (
                                <div
                                  key={row.id}
                                  className="relative flex h-full min-w-[56px] flex-1 items-end justify-center"
                                >
                                  <div
                                    role="img"
                                    aria-label={`${row.local_date}: ${val} millimeters rainfall`}
                                    style={{ height: `${pct}%` }}
                                    className={cn(
                                      "relative w-full max-w-[52px] rounded-t-md transition-all",
                                      isAbove ? "bg-[#F4B740]" : "bg-[#0F766E]"
                                    )}
                                  >
                                    <span className="telemetry absolute right-0 bottom-full left-0 mb-1 text-center text-xs font-semibold whitespace-nowrap text-[#102A43]">
                                      {val} mm
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <div className="mt-2 flex gap-4">
                            {chartRows.map((row) => (
                              <span
                                key={`lbl-${row.id}`}
                                className="telemetry min-w-[56px] flex-1 text-center text-xs text-[#52677D]"
                              >
                                {row.local_date.slice(5)}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })()}

              <div className="manager-section-panel overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead className="border-b border-[#CBD5E1] bg-[#F8FAFC]">
                    <tr>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Site &amp; Time Zone
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Date
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Rainfall
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Data Type
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Retrieved
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E2EC]">
                    {overview.weatherRecords.map((w) => {
                      const statusMeta = formatWeatherHistoryStatus(
                        w.data_source,
                        w.fetch_status
                      );
                      const threshold =
                        activeProject?.policy.rain_threshold_mm ?? null;
                      const isAbove =
                        w.fetch_status === "success" &&
                        w.rainfall_mm !== null &&
                        threshold !== null &&
                        w.rainfall_mm >= threshold;

                      return (
                        <tr key={w.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#102A43]">
                              {w.siteName}
                            </p>
                            <p className="telemetry text-[#52677D]">
                              {w.timezone}
                            </p>
                          </td>
                          <td className="telemetry px-4 py-3 font-semibold whitespace-nowrap text-[#102A43]">
                            {w.local_date}
                          </td>
                          <td className="px-4 py-3 text-[#102A43]">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="telemetry">
                                {w.rainfall_mm !== null
                                  ? `${w.rainfall_mm} mm`
                                  : "Weather Data Unavailable"}
                              </strong>
                              {typeof w.raw_metadata?.precipitationHours ===
                                "number" && (
                                <span className="telemetry text-[#52677D]">
                                  · {w.raw_metadata.precipitationHours} hours
                                </span>
                              )}
                              {w.fetch_status === "success" &&
                                w.rainfall_mm !== null &&
                                threshold !== null && (
                                  <StatusPill tone={isAbove ? "amber" : "teal"}>
                                    {isAbove
                                      ? "Rainfall Above Threshold"
                                      : "Rainfall Below Threshold"}
                                  </StatusPill>
                                )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill tone={statusMeta.tone}>
                              {statusMeta.label}
                            </StatusPill>
                          </td>
                          <td className="telemetry px-4 py-3 whitespace-nowrap text-[#52677D]">
                            <LocalDateTime iso={w.fetched_at} variant="dateTime" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Manager Decisions */}
        {activeTab === "history" &&
          (overview.loadErrors.history ? (
            <QuietNotice tone="amber" title="Could not load Manager Decisions">
              {overview.loadErrors.history}
            </QuietNotice>
          ) : overview.history.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No manager decisions recorded yet"
              description="Weather checks and manager decisions for this project will appear here permanently."
            />
          ) : (
            <div className="space-y-3">
              {overview.history.map((h) => {
                const display = classifyManagerDecisionDisplay({
                  eventType: h.eventType,
                  reason: h.reason,
                  previousAmount: h.previousAmount,
                  newAmount: h.newAmount,
                  enforcementEnabled,
                });

                const borderColor =
                  display.kind === "weather_accepted" ||
                  display.kind === "amount_adjusted"
                    ? "border-l-[#0F766E]"
                    : display.kind === "weather_not_accepted"
                    ? "border-l-[#F4B740]"
                    : "border-l-[#102A43]";

                return (
                  <article
                    key={h.id}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border border-[#D9E2EC] border-l-[3px] bg-white p-4 text-xs shadow-[var(--shadow-card)] sm:flex-row sm:items-start sm:justify-between",
                      borderColor
                    )}
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill
                          tone={
                            display.tone === "verified"
                              ? "teal"
                              : display.tone === "info"
                              ? "navy"
                              : "canvas"
                          }
                        >
                          {display.label}
                        </StatusPill>
                        <span className="font-semibold text-[#102A43]">
                          {h.milestoneTitle}
                        </span>
                        <span className="text-[#52677D]">
                          by {h.actorName}
                        </span>
                      </div>

                      {display.isInformational ? (
                        <div className="space-y-1 text-[#334E68]">
                          {(display.weatherDate ||
                            display.rainfallText ||
                            display.thresholdText) && (
                            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              {display.weatherDate && (
                                <span>
                                  <strong>Date:</strong>{" "}
                                  <span className="telemetry">
                                    {display.weatherDate}
                                  </span>
                                </span>
                              )}
                              {display.rainfallText && (
                                <span>
                                  <strong>Rainfall:</strong>{" "}
                                  <span className="telemetry">
                                    {display.rainfallText}
                                  </span>
                                </span>
                              )}
                              {display.thresholdText && (
                                <span>
                                  <strong>Threshold:</strong>{" "}
                                  <span className="telemetry">
                                    {display.thresholdText}
                                  </span>
                                </span>
                              )}
                            </p>
                          )}
                          <p className="text-[#52677D]">
                            {h.eventType === "overridden"
                              ? h.previousAmount !== null &&
                                h.previousAmount !== 0
                                ? `No financial deduction applied (stored audit record: ${h.previousAmount} → ${h.newAmount ?? 0}).`
                                : "No financial deduction applied."
                              : "Late fees were off when this record was saved."}
                          </p>
                        </div>
                      ) : (
                        <p className="text-[#334E68]">
                          {h.newAmount !== null
                            ? `Stored amount: ${h.previousAmount ?? "—"} → ${h.newAmount}`
                            : "Assessment updated."}
                        </p>
                      )}

                      {display.explanation && (
                        <p className="rounded-lg bg-[#F5F7FA] px-3 py-2 text-[#102A43]">
                          {display.explanation}
                        </p>
                      )}
                    </div>

                    <LocalDateTime
                      iso={h.createdAt}
                      variant="dateTime"
                      className="telemetry shrink-0 text-[#52677D]"
                    />
                  </article>
                );
              })}
            </div>
          ))}

        {/* TAB 4: Notifications */}
        {activeTab === "notifications" && (
          <div className="space-y-3">
            {!overview.emailDeliveryConfigured && (
              <QuietNotice
                tone="navy"
                title="Email updates are not set up yet."
              >
                Your team can still see updates in AuditTrail.
              </QuietNotice>
            )}

            {overview.loadErrors.notifications ? (
              <QuietNotice tone="amber" title="Could not load Notifications">
                {overview.loadErrors.notifications}
              </QuietNotice>
            ) : overview.notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" />}
                title="No notifications for this project yet"
                description="Project activity updates will appear here when team members submit or review work."
              />
            ) : (
              <div className="manager-section-panel overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead className="border-b border-[#CBD5E1] bg-[#F8FAFC]">
                    <tr>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Update
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Recipient
                      </th>
                      <th className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase">
                        Delivery Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E2EC]">
                    {overview.notifications.map((n) => {
                      const activityMessage = formatNotificationActivityMessage({
                        eventType: n.event_type,
                        milestoneTitle: n.milestone_title,
                        fallbackSubject: n.subject,
                      });
                      const recipientLabel =
                        n.recipient_label ||
                        formatRecipientDisplayLabel({
                          recipientEmail: n.recipient_email,
                          eventType: n.event_type,
                        });
                      const canRetry =
                        overview.emailDeliveryConfigured &&
                        n.delivery_status === "failed";

                      return (
                        <tr key={n.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#102A43]">
                              {activityMessage}
                            </p>
                            <p className="telemetry mt-0.5 text-[#52677D]">
                              <LocalDateTime
                                iso={n.created_at}
                                variant="dateTime"
                              />
                            </p>
                          </td>
                          <td className="px-4 py-3 text-[#334E68]">
                            {recipientLabel}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              {getDeliveryBadge(n.delivery_status)}
                              {canRetry && (
                                <ManagerActionButton
                                  size="xs"
                                  tone="glass"
                                  loading={retryingNotifId === n.id}
                                  loadingLabel="Sending..."
                                  onClick={() =>
                                    void handleRetryNotification(n.id)
                                  }
                                >
                                  Send Again
                                </ManagerActionButton>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Record / Update Decision Modal */}
      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => !overrideSubmitting && setOverrideTarget(null)}
        title={
          overrideTarget?.enforcementEnabled
            ? "Adjust Late-Fee Amount"
            : "Record Weather Decision"
        }
        description={
          overrideTarget
            ? `${overrideTarget.milestoneTitle} (${overrideTarget.projectName})`
            : undefined
        }
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={overrideSubmitting}
              onClick={() => setOverrideTarget(null)}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              type="submit"
              form="penalty-override-form"
              tone="teal"
              shimmer
              loading={overrideSubmitting}
              loadingLabel="Saving..."
            >
              {overrideTarget?.enforcementEnabled
                ? "Save Adjustment"
                : "Save Decision"}
            </ManagerActionButton>
          </>
        }
      >
        <form
          id="penalty-override-form"
          onSubmit={handleConfirmOverride}
          className="space-y-4"
        >
          <div className="flex items-start gap-2.5 rounded-lg border border-[#D9E2EC] bg-[#F5F7FA] p-3 text-xs text-[#334E68]">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]"
              aria-hidden="true"
            />
            <span>
              {overrideTarget?.enforcementEnabled
                ? "Enter a clear explanation. Adjustments are saved permanently in Manager Decisions."
                : "Late fees are off. Your decision and explanation are saved in Manager Decisions with no deduction. Photo approval remains separate in Evidence Review."}
            </span>
          </div>

          {overrideTarget?.enforcementEnabled ? (
            <Input
              label={`Adjusted Amount (${
                overrideTarget?.assessment?.currency_snapshot ?? "Currency"
              })`}
              type="number"
              min={0}
              step="0.01"
              required
              telemetry
              value={overrideAmountInput}
              onChange={(e) => setOverrideAmountInput(e.target.value)}
            />
          ) : (
            <fieldset className="space-y-2 text-xs">
              <legend className="font-semibold text-[#102A43]">
                Your decision
              </legend>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-3 py-2.5 hover:bg-[#F5F7FA]">
                <input
                  type="radio"
                  name="delay-decision-choice"
                  checked={delayDecisionChoice === "accept_weather_delay"}
                  onChange={() => setDelayDecisionChoice("accept_weather_delay")}
                />
                <span className="font-medium text-[#102A43]">
                  Weather Delay Accepted — No Deduction
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#D9E2EC] bg-white px-3 py-2.5 hover:bg-[#F5F7FA]">
                <input
                  type="radio"
                  name="delay-decision-choice"
                  checked={delayDecisionChoice === "deny_weather_delay"}
                  onChange={() => setDelayDecisionChoice("deny_weather_delay")}
                />
                <span className="font-medium text-[#102A43]">
                  Weather Delay Not Accepted — No Deduction
                </span>
              </label>
            </fieldset>
          )}

          <Textarea
            label={
              overrideTarget?.enforcementEnabled
                ? "Explanation"
                : "Explanation (include date and rainfall if relevant)"
            }
            required
            rows={3}
            value={overrideReasonInput}
            onChange={(e) => {
              setOverrideReasonInput(e.target.value);
              if (overrideError) setOverrideError(null);
            }}
            error={overrideError ?? undefined}
            placeholder="e.g., Reviewed Open-Meteo rainfall estimate for 2026-12-05 (18.8 mm >= 10 mm threshold)..."
          />
        </form>
      </Modal>
    </ManagerShell>
  );
}
