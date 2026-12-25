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
  MetricCard,
  MilestoneStatusPill,
  Modal,
  Textarea,
} from "@/components/ui";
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
      return <Badge tone="info">Computed</Badge>;
    case "manual_review_required":
      return <Badge tone="warning">Manual Review Required</Badge>;
    case "overridden":
      return <Badge tone="verified">Manager Overridden</Badge>;
    case "disabled_unconfirmed":
    default:
      return <Badge tone="neutral">Enforcement Disabled</Badge>;
  }
}

function getDeliveryBadge(status: string) {
  switch (status) {
    case "sent":
      return <Badge tone="verified">Email Sent</Badge>;
    case "failed":
      return <Badge tone="danger">Failed</Badge>;
    case "skipped_demo":
      return <Badge tone="neutral">In-App Only / Demo</Badge>;
    default:
      return <Badge tone="warning">Pending</Badge>;
  }
}

function formatWeatherSourceStatus(dataSource: string, fetchStatus: string) {
  if (fetchStatus === "pending_archive") {
    return "Recent Weather Pending";
  }
  if (fetchStatus !== "success") {
    return "Weather Unavailable";
  }
  return dataSource === "era5_archive"
    ? "Confirmed Weather Archive · Verified"
    : "Recent Forecast · Provisional";
}

function formatHistoryEventLabel(eventType: string) {
  switch (eventType) {
    case "overridden":
      return "Manager Override";
    case "disabled_unconfirmed":
      return "Informational (Enforcement Off)";
    default:
      return "Delay Assessed";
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

  // Override modal state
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
    if (!selectedProjectId) return;
    setEvaluating(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/manager/penalties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedProjectId,
          ...(milestoneId ? { milestoneId } : {}),
          preserveOverride: true,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          title: "Evaluation Failed",
          message:
            json?.message ??
            "Could not evaluate milestone penalties and weather records.",
        });
        return;
      }

      const evaluated = json.data?.evaluatedCount ?? 0;
      const proj = overview.projects.find((p) => p.id === selectedProjectId);
      setFeedback({
        tone: proj?.policy.penalty_enforcement_enabled ? "success" : "info",
        title: `Evaluated ${evaluated} Milestone(s)`,
        message: proj?.policy.penalty_enforcement_enabled
          ? "Open-Meteo weather records synced and daily penalty breakdowns saved atomically."
          : "Recorded assessments with enforcement disabled because project penalty rules are not yet enabled in Project Policies.",
      });
      await refreshOverview(selectedProjectId);
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        title: "Network Error",
        message: "Failed to reach the penalty & weather service.",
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
    if (!overrideTarget?.assessment) return;

    const parsedAmount = Number(overrideAmountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setOverrideError("Enter a valid non-negative monetary amount.");
      return;
    }
    if (overrideReasonInput.trim().length < 5) {
      setOverrideError(
        "Enter a clear audit reason (at least 5 characters) explaining this override."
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
        setOverrideError(json?.message ?? "Override could not be saved.");
        return;
      }

      setOverrideTarget(null);
      setFeedback({
        tone: "success",
        title: json.replayed
          ? "Override Already Recorded (Safe Replay)"
          : "Penalty Override Saved",
        message: `Override recorded for ${overrideTarget.milestoneTitle} and logged in immutable penalty audit history.`,
      });
      await refreshOverview(selectedProjectId || undefined);
      router.refresh();
    } catch {
      setOverrideError("Network error saving penalty override.");
    } finally {
      setOverrideSubmitting(false);
    }
  }

  async function handleRetryNotification(notificationId: string) {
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
          title: "Retry Blocked or Unconfigured",
          message:
            json?.message ?? "Could not retry email notification delivery.",
        });
        return;
      }

      setFeedback({
        tone:
          json.data?.deliveryStatus === "sent" ? "success" : "warning",
        title:
          json.data?.deliveryStatus === "sent"
            ? "Email Delivered"
            : "Delivery Still Failing",
        message:
          json.data?.deliveryStatus === "sent"
            ? "Notification delivered successfully via Resend."
            : json.data?.error ?? "Email provider rejected the delivery attempt.",
      });
      await refreshOverview(selectedProjectId || undefined);
    } finally {
      setRetryingNotifId(null);
    }
  }

  const activeProject = overview.projects.find((p) => p.id === selectedProjectId);
  const filteredItems = selectedProjectId
    ? overview.items.filter((i) => i.projectId === selectedProjectId)
    : overview.items;

  return (
    <ManagerShell
      pageTitle="Weather Exemptions & Penalties"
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
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* KPI Row */}
        <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <MetricCard
            label="Evaluated Milestones"
            value={overview.counts.evaluatedMilestones}
            subtext={`${overview.counts.disabledUnconfirmed} enforcement disabled`}
            tone="default"
            icon={<Scale className="h-4 w-4" />}
          />
          <MetricCard
            label="Rain-Exempt Days"
            value={overview.counts.totalRainExemptDays}
            subtext="Verified via Open-Meteo"
            tone="verified"
            icon={<CloudRain className="h-4 w-4" />}
          />
          <MetricCard
            label="Manual Review Held"
            value={overview.counts.manualReviewRequired}
            subtext="Recent weather pending or unavailable"
            tone="warning"
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <MetricCard
            label="Overrides / Email Alerts"
            value={overview.counts.overridden}
            subtext={`${overview.counts.failedEmails} failed email(s)`}
            tone={overview.counts.failedEmails > 0 ? "danger" : "default"}
            icon={<Mail className="h-4 w-4" />}
          />
        </section>

        {/* Evaluation Toolbar */}
        <section className="rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px]">
                <label
                  htmlFor="penalty-project-select"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Target Project
                </label>
                <select
                  id="penalty-project-select"
                  value={selectedProjectId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedProjectId(next);
                    void refreshOverview(next || undefined);
                  }}
                  className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-ink focus:border-accent"
                >
                  {overview.projects.length === 0 ? (
                    <option value="">No managed projects yet</option>
                  ) : (
                    overview.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.policy.penalty_enforcement_enabled
                          ? " (Enforcement Active)"
                          : " (Enforcement Off)"}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <Button
                size="md"
                loading={evaluating}
                disabled={!selectedProjectId}
                onClick={() => void handleEvaluateProject()}
              >
                <CloudRain className="h-4 w-4" aria-hidden="true" />
                Evaluate Penalties &amp; Sync Open-Meteo
              </Button>
            </div>

            {selectedProjectId && (
              <Link
                href={`/manager/projects/${selectedProjectId}`}
                className="text-xs font-semibold text-accent hover:underline"
              >
                Configure Project Rules &rarr;
              </Link>
            )}
          </div>

          {activeProject && !activeProject.policy.penalty_enforcement_enabled && (
            <Alert
              tone="warning"
              title="Penalty Enforcement Currently Disabled for Selected Project"
            >
              Assessments remain informational only (Enforcement Off) until you
              save confirmed delay rules (currency, daily rate, rainfall
              threshold) and enable enforcement inside{" "}
              <Link
                href={`/manager/projects/${activeProject.id}`}
                className="font-semibold underline"
              >
                Project Policy Controls
              </Link>
              . Weather assessments support delay tracking and do not act as
              automatic deductions.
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
          aria-label="Weather and penalty sections"
          className="flex flex-wrap gap-2 border-b border-border pb-3"
        >
          {(
            [
              {
                id: "assessments",
                label: `Penalty Assessments (${filteredItems.length})`,
              },
              {
                id: "weather",
                label: `Site Weather Records (${overview.weatherRecords.length})`,
              },
              {
                id: "history",
                label: `Audit History (${overview.history.length})`,
              },
              {
                id: "notifications",
                label: `Email Delivery & Retries (${overview.notifications.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === tab.id
                  ? "bg-accent text-white"
                  : "bg-surface border border-border text-ink-secondary hover:bg-subtle hover:text-ink"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: Assessments */}
        {activeTab === "assessments" &&
          (filteredItems.length === 0 ? (
            <EmptyState
              icon={<Scale className="h-5 w-5" />}
              title="No milestones found"
              description="Create a site and milestones in your project first, then run Evaluate Penalties & Sync Open-Meteo."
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
                    className="rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] space-y-3"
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
                          <span suppressHydrationWarning className="telemetry">
                            {new Date(item.milestoneDueAt).toLocaleString()}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {effectiveAmount !== null && (
                          <div className="rounded-lg border border-border bg-canvas px-3 py-1.5 text-right">
                            <p className="text-[10px] font-semibold uppercase text-ink-muted">
                              {a?.status === "overridden"
                                ? "Overridden Amount"
                                : "Computed Penalty"}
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
                          Sync / Re-evaluate
                        </Button>
                        {a && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openOverrideModal(item)}
                          >
                            Override Amount
                          </Button>
                        )}
                      </div>
                    </div>

                    {a && (
                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-canvas p-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-ink-muted">Net Late Days</span>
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
                            Manual Review Days
                          </span>
                          <p className="telemetry font-semibold text-warning">
                            {a.manual_review_days}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">
                            Chargeable Days
                          </span>
                          <p className="telemetry font-semibold text-danger">
                            {a.chargeable_days}
                          </p>
                        </div>
                      </div>
                    )}

                    {a?.status === "overridden" && a.override_reason && (
                      <Alert tone="info" title="Manager Override Recorded">
                        Override by <strong>{item.overriddenByName}</strong>:{" "}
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
                            ? "Hide daily weather breakdown"
                            : `View daily breakdown (${a.breakdown.length} day(s))`}
                        </button>

                        {expanded && (
                          <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead className="border-b border-border bg-canvas">
                                <tr>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Local Date
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Classification
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Rainfall
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Source
                                  </th>
                                  <th className="px-3 py-2 font-semibold text-ink-secondary">
                                    Audit Reason
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {a.breakdown.map((day) => (
                                  <tr key={day.localDate}>
                                    <td className="px-3 py-2 telemetry font-semibold text-ink">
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
                                        {day.dayStatus}
                                      </Badge>
                                    </td>
                                    <td className="px-3 py-2 telemetry text-ink">
                                      {day.rainfallMm !== null
                                        ? `${day.rainfallMm} mm`
                                        : "Unavailable"}
                                    </td>
                                    <td className="px-3 py-2 telemetry text-ink-muted">
                                      {day.dataSource ?? "n/a"}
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

        {/* TAB 2: Weather Cache */}
        {activeTab === "weather" && (
          <div className="space-y-3">
            <p className="text-xs text-ink-secondary">
              Weather telemetry sourced from{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-accent underline"
              >
                Open-Meteo.com
              </a>{" "}
              (CC BY 4.0). Recent dates within the ~5-day archive lag are held
              for review and never assumed to have 0 mm rainfall.
            </p>
            {overview.weatherRecords.length === 0 ? (
              <EmptyState
                icon={<CloudRain className="h-5 w-5" />}
                title="No cached weather records yet"
                description="Run Evaluate Penalties & Sync Open-Meteo once enforcement is configured to cache daily site rainfall."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-[var(--shadow-card)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-canvas">
                    <tr>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Site &amp; Timezone
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Local Date
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Variable / Rainfall
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Source / Status
                      </th>
                      <th className="px-4 py-3 font-semibold text-ink-secondary">
                        Retrieved At
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {overview.weatherRecords.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{w.siteName}</p>
                          <p className="telemetry text-ink-muted">{w.timezone}</p>
                        </td>
                        <td className="px-4 py-3 telemetry font-semibold text-ink">
                          {w.local_date}
                        </td>
                        <td className="px-4 py-3 telemetry text-ink">
                          {w.weather_variable ?? "n/a"}:{" "}
                          <strong>
                            {w.rainfall_mm !== null
                              ? `${w.rainfall_mm} mm`
                              : "Awaiting Confirmation (Not Treated as 0 mm)"}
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
                        <td
                          suppressHydrationWarning
                          className="px-4 py-3 telemetry text-ink-muted"
                        >
                          {new Date(w.fetched_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Audit History */}
        {activeTab === "history" &&
          (overview.history.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No penalty audit history yet"
              description="Evaluations and manager overrides append immutable audit records here."
            />
          ) : (
            <div className="space-y-2.5">
              {overview.history.map((h) => (
                <div
                  key={h.id}
                  className="rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] flex flex-wrap items-start justify-between gap-3 text-xs"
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
                      Status: {h.previousStatus ?? "none"} &rarr;{" "}
                      <strong>{h.newStatus}</strong>
                      {h.newAmount !== null &&
                        ` · Amount: ${h.previousAmount ?? "n/a"} -> ${h.newAmount}`}
                    </p>
                    {h.reason && (
                      <p className="rounded bg-canvas px-2.5 py-1.5 text-ink">
                        Reason: {h.reason}
                      </p>
                    )}
                  </div>
                  <span
                    suppressHydrationWarning
                    className="telemetry text-ink-muted"
                  >
                    {new Date(h.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          ))}

        {/* TAB 4: Notification Delivery & Retry Queue */}
        {activeTab === "notifications" &&
          (overview.notifications.length === 0 ? (
            <EmptyState
              icon={<Mail className="h-5 w-5" />}
              title="No project notifications recorded yet"
              description="Submissions, review decisions, and delay records generate in-app and email notifications logged here."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-[var(--shadow-card)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-canvas">
                  <tr>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Subject &amp; Event
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Recipient
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Delivery Status
                    </th>
                    <th className="px-4 py-3 font-semibold text-ink-secondary">
                      Attempts / Error
                    </th>
                    <th className="px-4 py-3 text-right font-semibold text-ink-secondary">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {overview.notifications.map((n) => (
                    <tr key={n.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{n.subject}</p>
                        <p className="telemetry text-[11px] text-ink-muted">
                          {n.event_type} ·{" "}
                          <span suppressHydrationWarning>
                            {new Date(n.created_at).toLocaleString()}
                          </span>
                        </p>
                      </td>
                      <td className="px-4 py-3 telemetry text-ink-secondary">
                        {n.recipient_email}
                      </td>
                      <td className="px-4 py-3">
                        {getDeliveryBadge(n.delivery_status)}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        <span className="telemetry">
                          #{n.attempt_count} attempt(s)
                        </span>
                        {n.last_error && (
                          <p className="mt-0.5 max-w-xs truncate text-[11px] text-danger">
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
                            Retry Email
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-verified font-semibold">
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

      {/* Override Modal */}
      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => !overrideSubmitting && setOverrideTarget(null)}
        title="Override Milestone Penalty Amount"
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
              Confirm Override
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
              Financial overrides require a justification and write permanently
              to the append-only audit log.
            </span>
          </div>

          <Input
            label={`Override Amount (${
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
            label="Mandatory Override Justification"
            required
            rows={3}
            value={overrideReasonInput}
            onChange={(e) => {
              setOverrideReasonInput(e.target.value);
              if (overrideError) setOverrideError(null);
            }}
            error={overrideError ?? undefined}
            placeholder="e.g., Localized rooftop rain event verified on site logs or client waiver granted..."
          />
        </form>
      </Modal>
    </ManagerShell>
  );
}
