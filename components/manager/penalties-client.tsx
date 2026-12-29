"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  CloudRain,
  History,
  Mail,
  RefreshCw,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  LocalDateTime,
  MetricCard,
  MilestoneStatusPill,
  Modal,
  Textarea,
} from "@/components/ui";
import {
  formatAssessmentStatusLabel,
  formatDelayDayStatusLabel,
  formatNotificationEventLabel,
  formatWeatherSourceLabel,
  formatWeatherVariableLabel,
  pluralize,
} from "@/lib/domain/manager-labels";
import type {
  ManagerPenaltiesOverview,
  PenaltyOverviewItem,
} from "@/lib/server/penalties";
import { cn } from "@/lib/utils/cn";

export interface PenaltiesClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  pendingReviewCount: number;
  initialOverview: ManagerPenaltiesOverview;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pen-${crypto.randomUUID()}`;
  }
  return `pen-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getAssessmentBadge(status: string | undefined) {
  switch (status) {
    case "computed":
      return <Badge tone="info">Calculated</Badge>;
    case "manual_review_required":
      return <Badge tone="warning">Needs Weather Check</Badge>;
    case "overridden":
      return <Badge tone="verified">Adjusted</Badge>;
    case "disabled_unconfirmed":
    default:
      return <Badge tone="neutral">Turned Off</Badge>;
  }
}

function getDeliveryBadge(status: string) {
  switch (status) {
    case "sent":
      return <Badge tone="verified">Sent</Badge>;
    case "failed":
      return <Badge tone="danger">Failed</Badge>;
    case "skipped_demo":
      return <Badge tone="neutral">Not Sent (Demo Mode)</Badge>;
    default:
      return <Badge tone="warning">Pending</Badge>;
  }
}

function formatWeatherSourceStatus(dataSource: string, fetchStatus: string) {
  if (fetchStatus === "pending_archive") {
    return "Waiting for Confirmed Data";
  }
  if (fetchStatus !== "success") {
    return "Weather Unavailable";
  }
  return dataSource === "era5_archive"
    ? "Confirmed weather archive"
    : "Recent forecast (temporary)";
}

function formatHistoryEventLabel(eventType: string) {
  switch (eventType) {
    case "overridden":
      return "Amount Adjusted";
    case "disabled_unconfirmed":
      return "Info Only (Rules Off)";
    default:
      return "Delay Checked";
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
  const [selectedProjectId, setSelectedProjectId] = React.useState<string>(
    initialOverview.projects[0]?.id ?? ""
  );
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

  // Adjustment modal state
  const [overrideTarget, setOverrideTarget] =
    React.useState<PenaltyOverviewItem | null>(null);
  const [overrideAmountInput, setOverrideAmountInput] = React.useState("");
  const [overrideReasonInput, setOverrideReasonInput] = React.useState("");
  const [overrideSubmitting, setOverrideSubmitting] = React.useState(false);
  const [overrideError, setOverrideError] = React.useState<string | null>(null);

  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "warning" | "danger" | "info";
    title: string;
    message: string;
  } | null>(null);

  const overrideIdemRef = React.useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);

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

  const refreshOverview = React.useCallback(async (projectFilter?: string) => {
    setRefreshing(true);
    try {
      const qs = projectFilter ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      const res = await fetch(`/api/manager/penalties${qs}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          title: "Refresh Failed",
          message:
            json?.message ?? "Could not refresh delay and weather records.",
        });
        return;
      }
      setOverview(json.data as ManagerPenaltiesOverview);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Error",
        message: "Unable to reach the server to refresh delay and weather records.",
      });
    } finally {
      setRefreshing(false);
    }
  }, []);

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
          tone: "danger",
          title: "Delay Check Failed",
          message:
            json?.message ??
            "Could not update delay and weather records right now.",
        });
        return;
      }

      const evaluated = json.data?.evaluatedCount ?? 0;
      const proj = overview.projects.find((p) => p.id === effectiveProjectId);
      setFeedback({
        tone: proj?.policy.penalty_enforcement_enabled ? "success" : "info",
        title: `Checked ${pluralize(evaluated, "Milestone")}`,
        message: proj?.policy.penalty_enforcement_enabled
          ? "Weather records were updated and daily delay details saved safely."
          : "Saved for review only — late-fee rules are off, so weather records are not fetched and no amounts are charged.",
      });
      await refreshOverview(effectiveProjectId);
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Error",
        message: "Could not reach the delay and weather service.",
      });
    } finally {
      setEvaluating(false);
    }
  }

  function openOverrideModal(item: PenaltyOverviewItem) {
    if (!item.assessment) return;
    setOverrideTarget(item);
    setOverrideAmountInput(
      String(
        item.assessment.override_amount ?? item.assessment.computed_amount ?? 0
      )
    );
    setOverrideReasonInput(item.assessment.override_reason ?? "");
    setOverrideError(null);
  }

  async function handleConfirmOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideTarget?.assessment || overrideSubmitting) return;

    const parsedAmount = Number(overrideAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setOverrideError("Enter a valid amount of 0 or higher.");
      return;
    }
    if (overrideReasonInput.trim().length < 5) {
      setOverrideError(
        "Enter a clear reason (at least 5 characters) explaining this adjustment."
      );
      return;
    }

    setOverrideSubmitting(true);
    setOverrideError(null);
    try {
      const idemKey = getOverrideIdemKey(
        overrideTarget.assessment.id,
        overrideAmountInput,
        overrideReasonInput
      );
      const res = await fetch(
        `/api/manager/penalties/${overrideTarget.assessment.id}/override`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            overrideAmount: parsedAmount,
            overrideReason: overrideReasonInput.trim(),
            idempotencyKey: idemKey,
          }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setOverrideError(json?.message ?? "Adjustment could not be saved.");
        return;
      }

      setOverrideTarget(null);
      setFeedback({
        tone: "success",
        title: json.replayed
          ? "Adjustment Already Saved"
          : "Amount Adjustment Saved",
        message: `Updated ${overrideTarget.milestoneTitle} and saved your reason in permanent decision history.`,
      });
      await refreshOverview(selectedProjectId || undefined);
      router.refresh();
    } catch {
      setOverrideError("Network error while saving adjustment. Please try again.");
    } finally {
      setOverrideSubmitting(false);
    }
  }

  async function handleRetryNotification(notificationId: string) {
    if (retryingNotifId) return;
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
          tone: "warning",
          title: "Email Not Sent",
          message:
            json?.message ?? "Could not send this email update right now.",
        });
        return;
      }

      setFeedback({
        tone: json.data?.deliveryStatus === "sent" ? "success" : "warning",
        title:
          json.data?.deliveryStatus === "sent"
            ? "Email Sent"
            : "Email Delivery Failed",
        message:
          json.data?.deliveryStatus === "sent"
            ? "The email update was delivered successfully."
            : json.data?.error ?? "The email provider could not deliver this message.",
      });
      await refreshOverview(selectedProjectId || undefined);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Error",
        message: "Could not reach the email delivery service. Please try again.",
      });
    } finally {
      setRetryingNotifId(null);
    }
  }

  const activeProject =
    overview.projects.find((p) => p.id === selectedProjectId) ??
    overview.projects[0];
  const effectiveProjectId = activeProject?.id ?? "";
  const filteredItems = effectiveProjectId
    ? overview.items.filter((i) => i.projectId === effectiveProjectId)
    : overview.items;

  return (
    <ManagerShell
      pageTitle="Delays & Weather"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <Button
          size="sm"
          variant="secondary"
          loading={refreshing}
          onClick={() => void refreshOverview(selectedProjectId || undefined)}
          className="min-h-[40px]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* KPI Row */}
        <section
          aria-label="Delay and weather summary"
          className="grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          <MetricCard
            label="Checked"
            value={overview.counts.evaluatedMilestones}
            subtext={`${overview.counts.disabledUnconfirmed} rules off`}
            tone="default"
            icon={<Scale className="h-4 w-4" />}
            className="flex flex-col justify-between border-t-2 border-t-[#102A43]"
          />
          <MetricCard
            label="Rain-Exempt"
            value={overview.counts.totalRainExemptDays}
            subtext="Verified weather data"
            tone="verified"
            icon={<CloudRain className="h-4 w-4" />}
            className="flex flex-col justify-between border-t-2 border-t-[#0F766E]"
          />
          <MetricCard
            label="Needs Check"
            value={overview.counts.manualReviewRequired}
            subtext="Recent weather pending"
            tone={overview.counts.manualReviewRequired > 0 ? "warning" : "default"}
            icon={<AlertTriangle className="h-4 w-4" />}
            className={`flex flex-col justify-between border-t-2 ${
              overview.counts.manualReviewRequired > 0
                ? "border-t-[#F4B740]"
                : "border-t-[#D9E2EC]"
            }`}
          />
          <MetricCard
            label="Adjusted Amounts"
            value={overview.counts.overridden}
            subtext="Manual adjustments saved"
            tone={overview.counts.overridden > 0 ? "verified" : "default"}
            icon={<History className="h-4 w-4" />}
            className={`flex flex-col justify-between border-t-2 ${
              overview.counts.overridden > 0
                ? "border-t-[#0F766E]"
                : "border-t-[#D9E2EC]"
            }`}
          />
        </section>

        {overview.counts.failedEmails > 0 && (
          <Alert tone="warning" title="Email Delivery Needs Attention">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {pluralize(overview.counts.failedEmails, "email update")} could
                not be delivered. Review details and retry from Email Updates.
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("notifications")}
                className="text-xs font-semibold text-[#102A43] underline hover:no-underline cursor-pointer"
              >
                View Email Updates &rarr;
              </button>
            </div>
          </Alert>
        )}

        {/* Action Toolbar */}
        <section className="space-y-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px]">
                <label
                  htmlFor="penalty-project-select"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Project
                </label>
                <select
                  id="penalty-project-select"
                  value={effectiveProjectId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedProjectId(next);
                    void refreshOverview(next || undefined);
                  }}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-canvas px-3 text-xs text-ink transition-colors hover:border-slate-300 focus:border-accent focus:outline-none"
                >
                  {overview.projects.length === 0 ? (
                    <option value="">No configured projects yet</option>
                  ) : (
                    overview.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.policy.penalty_enforcement_enabled
                          ? " (Rules On)"
                          : " (Rules Off)"}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <Button
                size="md"
                loading={evaluating}
                disabled={!effectiveProjectId}
                onClick={() => void handleEvaluateProject()}
              >
                <CloudRain className="h-4 w-4" aria-hidden="true" />
                Check Delays &amp; Weather
              </Button>
            </div>

            {effectiveProjectId && (
              <Link
                href={`/manager/projects/${effectiveProjectId}#settings`}
                className="self-center text-xs font-semibold text-accent hover:underline"
              >
                Project Settings &rarr;
              </Link>
            )}
          </div>

          {activeProject && !activeProject.policy.penalty_enforcement_enabled && (
            <Alert tone="info" title="Informational Mode — Late-Fee Rules Off">
              Weather and delay records are tracked safely for review without
              automatic deductions. You can enable late-fee rules anytime in{" "}
              <Link
                href={`/manager/projects/${activeProject.id}#settings`}
                className="font-semibold text-[#0F766E] underline hover:no-underline"
              >
                Project Settings
              </Link>
              .
            </Alert>
          )}
        </section>

        {feedback && (
          <Alert tone={feedback.tone} title={feedback.title}>
            {feedback.message}
          </Alert>
        )}

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="Delays and weather sections"
          className="flex flex-wrap gap-2 border-b border-slate-200/80 pb-3"
        >
          {(
            [
              {
                id: "assessments",
                label: `Delay Records (${filteredItems.length})`,
              },
              {
                id: "weather",
                label: `Weather History (${overview.weatherRecords.length})`,
              },
              {
                id: "history",
                label: `Decision History (${overview.history.length})`,
              },
              {
                id: "notifications",
                label: `Email Updates (${overview.notifications.length})`,
                badge: overview.counts.failedEmails > 0 ? overview.counts.failedEmails : 0,
              },
            ] as ReadonlyArray<{
              id: "assessments" | "weather" | "history" | "notifications";
              label: string;
              badge?: number;
            }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === tab.id
                  ? "bg-[#102A43] text-white"
                  : "border border-border bg-white text-ink-secondary hover:bg-subtle hover:text-ink"
              )}
            >
              <span>{tab.label}</span>
              {Boolean(tab.badge && tab.badge > 0) && (
                <span className="telemetry rounded-full bg-[#B42318] px-1.5 py-0.5 text-xs font-semibold text-white">
                  {tab.badge} failed
                </span>
              )}
            </button>
          ))}
        </div>

        {/* TAB 1: Delay Records */}
        {activeTab === "assessments" &&
          (filteredItems.length === 0 ? (
            <EmptyState
              icon={<Scale className="h-5 w-5" />}
              title="No milestones to check yet"
              description="Add a site and milestones to your project first, then click Check Delays & Weather."
            />
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const a = item.assessment;
                const expanded = expandedMilestoneId === item.milestoneId;
                const effectiveAmount = a
                  ? a.override_amount ?? a.computed_amount
                  : null;

                return (
                  <article
                    key={item.milestoneId}
                    className="space-y-3 rounded-xl border border-slate-200/90 bg-surface p-4 shadow-[var(--shadow-card)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-headline text-base font-semibold text-ink">
                            {item.milestoneTitle}
                          </h3>
                          <MilestoneStatusPill status={item.milestoneStatus} />
                          {getAssessmentBadge(a?.status)}
                        </div>
                        <p className="text-xs text-ink-secondary">
                          {item.projectName} · {item.siteName} (
                          <span className="telemetry">{item.siteTimezone}</span>)
                          · Due{" "}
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
                          <div className="rounded-lg border border-slate-200 bg-canvas px-3 py-1.5 text-right">
                            <p className="text-xs font-semibold text-ink-muted uppercase">
                              {a?.status === "overridden"
                                ? "Adjusted Amount"
                                : "Calculated Amount"}
                            </p>
                            <p className="telemetry text-sm font-bold text-ink">
                              {a?.currency_snapshot ?? ""} {effectiveAmount}
                            </p>
                          </div>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={evaluating}
                          onClick={() =>
                            void handleEvaluateProject(item.milestoneId)
                          }
                        >
                          Update Check
                        </Button>
                        {a && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openOverrideModal(item)}
                          >
                            Adjust Amount
                          </Button>
                        )}
                      </div>
                    </div>

                    {a && (
                      <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200/80 bg-canvas p-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-ink-muted">Late Days</span>
                          <p className="telemetry font-semibold text-ink">
                            {a.total_late_days}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">
                            Rain-Exempt Days
                          </span>
                          <p className="telemetry font-semibold text-verified">
                            {a.rain_exempt_days}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">
                            Needs Weather Check
                          </span>
                          <p className="telemetry font-semibold text-warning">
                            {a.manual_review_days}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">Counted as Late</span>
                          <p className="telemetry font-semibold text-danger">
                            {a.chargeable_days}
                          </p>
                        </div>
                      </div>
                    )}

                    {a?.status === "overridden" && a.override_reason && (
                      <Alert tone="info" title="Amount Adjusted">
                        Updated by <strong>{item.overriddenByName}</strong>:{" "}
                        {a.override_reason}
                      </Alert>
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
                          className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                        >
                          {expanded
                            ? "Hide daily details"
                            : `View daily details (${pluralize(a.breakdown.length, "day")})`}
                        </button>

                        {expanded && (
                          <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                              <thead className="border-b border-slate-200/80 bg-canvas">
                                <tr>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Date
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Day Status
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Rainfall
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Source
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Notes
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/80">
                                {a.breakdown.map((day) => (
                                  <tr key={day.localDate}>
                                    <td className="telemetry px-3 py-2 font-semibold text-ink">
                                      {day.localDate}
                                    </td>
                                    <td className="px-3 py-2">
                                      <Badge
                                        tone={
                                          day.dayStatus === "rain_exempt"
                                            ? "verified"
                                            : day.dayStatus === "chargeable"
                                            ? "danger"
                                            : day.dayStatus === "manual_review"
                                            ? "warning"
                                            : "neutral"
                                        }
                                      >
                                        {formatDelayDayStatusLabel(day.dayStatus)}
                                      </Badge>
                                    </td>
                                    <td className="telemetry px-3 py-2 text-ink">
                                      {day.rainfallMm !== null
                                        ? `${day.rainfallMm} mm`
                                        : "Unavailable"}
                                    </td>
                                    <td className="px-3 py-2 text-ink-muted">
                                      {formatWeatherSourceLabel(day.dataSource)}
                                    </td>
                                    <td className="px-3 py-2 text-ink-secondary">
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
            <p className="text-xs text-ink-secondary">
              Weather data by{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-accent underline"
              >
                Open-Meteo
              </a>{" "}
              (CC BY 4.0). Recent dates still waiting for confirmed weather data
              are held for manual check and never assumed dry.
            </p>
            {overview.weatherRecords.length === 0 ? (
              <EmptyState
                icon={<CloudRain className="h-5 w-5" />}
                title="No weather records yet"
                description="Click Check Delays & Weather to download daily rainfall records for your sites."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-surface shadow-[var(--shadow-card)]">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200/80 bg-canvas/80">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Site &amp; Time Zone
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Date
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Measurement &amp; Rainfall
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Status
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    {overview.weatherRecords.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{w.siteName}</p>
                          <p className="telemetry text-ink-muted">{w.timezone}</p>
                        </td>
                        <td className="telemetry px-4 py-3 font-semibold text-ink">
                          {w.local_date}
                        </td>
                        <td className="px-4 py-3 text-ink">
                          {formatWeatherVariableLabel(w.weather_variable)}:{" "}
                          <strong className="telemetry">
                            {w.rainfall_mm !== null
                              ? `${w.rainfall_mm} mm`
                              : "Waiting for confirmation"}
                          </strong>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              w.fetch_status === "success"
                                ? w.data_source === "era5_archive"
                                  ? "verified"
                                  : "info"
                                : w.fetch_status === "pending_archive"
                                ? "warning"
                                : "danger"
                            }
                          >
                            {formatWeatherSourceStatus(
                              w.data_source,
                              w.fetch_status
                            )}
                          </Badge>
                        </td>
                        <td className="telemetry px-4 py-3 text-ink-muted">
                          <LocalDateTime iso={w.fetched_at} variant="dateTime" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Decision History */}
        {activeTab === "history" &&
          (overview.history.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No decision history yet"
              description="Delay checks and amount adjustments will appear here permanently."
            />
          ) : (
            <div className="space-y-2.5">
              {overview.history.map((h) => (
                <div
                  key={h.id}
                  className={cn(
                    "flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border border-l-[3px] bg-white p-4 text-xs shadow-[var(--shadow-card)]",
                    h.eventType === "overridden"
                      ? "border-l-[#0F766E]"
                      : h.eventType === "disabled_unconfirmed"
                      ? "border-l-[#BCCCDC]"
                      : "border-l-[#102A43]"
                  )}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          h.eventType === "overridden"
                            ? "verified"
                            : h.eventType === "disabled_unconfirmed"
                            ? "neutral"
                            : "info"
                        }
                      >
                        {formatHistoryEventLabel(h.eventType)}
                      </Badge>
                      <span className="font-semibold text-ink">
                        {h.milestoneTitle}
                      </span>
                      <span className="text-ink-muted">by {h.actorName}</span>
                    </div>
                    <p className="text-ink-secondary">
                      Status:{" "}
                      {h.previousStatus
                        ? formatAssessmentStatusLabel(h.previousStatus)
                        : "None"}{" "}
                      &rarr;{" "}
                      <strong>{formatAssessmentStatusLabel(h.newStatus)}</strong>
                      {h.newAmount !== null &&
                        ` · Amount: ${h.previousAmount ?? "—"} → ${h.newAmount}`}
                    </p>
                    {h.reason && (
                      <p className="rounded bg-canvas px-2.5 py-1.5 text-ink">
                        Reason: {h.reason}
                      </p>
                    )}
                  </div>
                  <LocalDateTime
                    iso={h.createdAt}
                    variant="dateTime"
                    className="telemetry text-ink-muted"
                  />
                </div>
              ))}
            </div>
          ))}

        {/* TAB 4: Email Updates */}
        {activeTab === "notifications" &&
          (overview.notifications.length === 0 ? (
            <EmptyState
              icon={<Mail className="h-5 w-5" />}
              title="No email updates yet"
              description="Email updates from submissions, reviews, and delay checks will appear here."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-surface shadow-[var(--shadow-card)]">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-canvas/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Message
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Recipient
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Status
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Attempts
                    </th>
                    <th className="px-4 py-3 text-right font-semibold text-ink-secondary">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {overview.notifications.map((n) => (
                    <tr key={n.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{n.subject}</p>
                        <p className="text-xs text-ink-muted">
                          {formatNotificationEventLabel(n.event_type)} ·{" "}
                          <LocalDateTime
                            iso={n.created_at}
                            variant="dateTime"
                            className="telemetry"
                          />
                        </p>
                      </td>
                      <td className="telemetry px-4 py-3 text-ink-secondary">
                        {n.recipient_email}
                      </td>
                      <td className="px-4 py-3">
                        {getDeliveryBadge(n.delivery_status)}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        <span className="telemetry">
                          {pluralize(n.attempt_count, "attempt")}
                        </span>
                        {n.last_error && (
                          <p className="mt-0.5 max-w-xs truncate text-xs text-danger">
                            {n.last_error}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {n.delivery_status !== "sent" ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={retryingNotifId === n.id}
                            onClick={() => void handleRetryNotification(n.id)}
                          >
                            Send Again
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-verified">
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Sent
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </div>

      {/* Adjustment Modal */}
      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => !overrideSubmitting && setOverrideTarget(null)}
        title="Adjust Delay Amount"
        description={
          overrideTarget
            ? `${overrideTarget.milestoneTitle} (${overrideTarget.projectName})`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              disabled={overrideSubmitting}
              onClick={() => setOverrideTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="penalty-override-form"
              loading={overrideSubmitting}
            >
              Save Adjustment
            </Button>
          </>
        }
      >
        <form
          id="penalty-override-form"
          onSubmit={handleConfirmOverride}
          className="space-y-4"
        >
          <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-ink)]">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>
              Adjusting an amount requires a clear reason and is saved
              permanently in decision history.
            </span>
          </div>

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

          <Textarea
            label="Reason for Adjustment"
            required
            rows={3}
            value={overrideReasonInput}
            onChange={(e) => {
              setOverrideReasonInput(e.target.value);
              if (overrideError) setOverrideError(null);
            }}
            error={overrideError ?? undefined}
            placeholder="e.g., Heavy local rain confirmed in site log, or waiver approved by client..."
          />
        </form>
      </Modal>
    </ManagerShell>
  );
}
