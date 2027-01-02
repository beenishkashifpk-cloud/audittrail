"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Filter,
  Inbox,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Button,
  CardSkeleton,
  DuplicateStatusPill,
  EmptyState,
  LocalDateTime,
  MetricCard,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
} from "@/components/ui";
import { formatHumanDistanceAway } from "@/lib/domain/display-text";
import { formatWorkerLocationLabel } from "@/lib/domain/worker-labels";
import type { ManagerReviewQueuePayload } from "@/lib/domain/reviews";
import type {
  DuplicateStatus,
  SubmissionReviewStatus,
  SystemVerificationStatus,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";

export interface ReviewQueueClientProps {
  userName: string;
  userEmail: string;
  authorizedRoles: string[];
  initialQueue: ManagerReviewQueuePayload;
  initialReviewStatus?: "all" | SubmissionReviewStatus;
  initialVerificationFilter?: "all" | "attention" | SystemVerificationStatus;
  initialProjectId?: string;
}

type VerificationFilter = "all" | "attention" | SystemVerificationStatus;

export function ReviewQueueClient({
  userName,
  userEmail,
  authorizedRoles,
  initialQueue,
  initialReviewStatus,
  initialVerificationFilter,
  initialProjectId,
}: ReviewQueueClientProps) {
  const router = useRouter();
  const [queue, setQueue] = React.useState<ManagerReviewQueuePayload>(initialQueue);
  const [search, setSearch] = React.useState("");
  const [projectId, setProjectId] = React.useState<string>(initialProjectId ?? "");
  const [siteId, setSiteId] = React.useState<string>("");
  const [milestoneId, setMilestoneId] = React.useState<string>("");
  const [reviewStatus, setReviewStatus] = React.useState<
    "all" | SubmissionReviewStatus
  >(() =>
    initialReviewStatus ??
    (initialVerificationFilter && initialVerificationFilter !== "all"
      ? "all"
      : initialQueue.counts.pendingReview > 0
      ? "pending_review"
      : "all")
  );
  const [verificationStatus, setVerificationStatus] =
    React.useState<VerificationFilter>(initialVerificationFilter ?? "all");
  const [duplicateStatus, setDuplicateStatus] = React.useState<
    "all" | DuplicateStatus
  >("all");

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showMoreFilters, setShowMoreFilters] = React.useState<boolean>(
    Boolean(initialVerificationFilter && initialVerificationFilter !== "all")
  );

  const syncUrlParams = React.useCallback(
    (next: {
      status?: "all" | SubmissionReviewStatus;
      checks?: VerificationFilter;
      projectId?: string;
    }) => {
      const targetStatus = next.status ?? reviewStatus;
      const targetChecks = next.checks ?? verificationStatus;
      const targetProject =
        next.projectId !== undefined ? next.projectId : projectId;
      const params = new URLSearchParams();
      if (targetStatus !== "all") params.set("status", targetStatus);
      if (targetChecks !== "all") params.set("checks", targetChecks);
      if (targetProject) params.set("projectId", targetProject);
      const qs = params.toString();
      router.replace(qs ? `/manager/reviews?${qs}` : "/manager/reviews", {
        scroll: false,
      });
    },
    [router, reviewStatus, verificationStatus, projectId]
  );

  const availableSites = React.useMemo(() => {
    if (!projectId) return queue.filters.sites;
    return queue.filters.sites.filter((s) => s.projectId === projectId);
  }, [queue.filters.sites, projectId]);

  const availableMilestones = React.useMemo(() => {
    return queue.filters.milestones.filter((m) => {
      if (projectId && m.projectId !== projectId) return false;
      if (siteId && m.siteId !== siteId) return false;
      return true;
    });
  }, [queue.filters.milestones, projectId, siteId]);

  const refreshFromServer = React.useCallback(
    async (overrides?: {
      projectId?: string;
      siteId?: string;
      milestoneId?: string;
    }) => {
      const targetProject =
        overrides?.projectId !== undefined ? overrides.projectId : projectId;
      const targetSite =
        overrides?.siteId !== undefined ? overrides.siteId : siteId;
      const targetMilestone =
        overrides?.milestoneId !== undefined
          ? overrides.milestoneId
          : milestoneId;

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (targetProject) params.set("projectId", targetProject);
        if (targetSite) params.set("siteId", targetSite);
        if (targetMilestone) params.set("milestoneId", targetMilestone);
        const query = params.toString();
        const res = await fetch(
          `/api/manager/reviews${query ? `?${query}` : ""}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setError(json?.message ?? "Could not refresh submissions right now.");
          return;
        }
        setQueue(json.data as ManagerReviewQueuePayload);
      } catch {
        setError(
          "Connection lost while loading submissions. Check your internet and try again."
        );
      } finally {
        setLoading(false);
      }
    },
    [projectId, siteId, milestoneId]
  );

  function handleProjectChange(nextProjectId: string) {
    setProjectId(nextProjectId);
    setSiteId("");
    setMilestoneId("");
    syncUrlParams({ projectId: nextProjectId });
    void refreshFromServer({
      projectId: nextProjectId,
      siteId: "",
      milestoneId: "",
    });
  }

  function handleSiteChange(nextSiteId: string) {
    setSiteId(nextSiteId);
    setMilestoneId("");
    void refreshFromServer({ siteId: nextSiteId, milestoneId: "" });
  }

  function handleMilestoneChange(nextMilestoneId: string) {
    setMilestoneId(nextMilestoneId);
    void refreshFromServer({ milestoneId: nextMilestoneId });
  }

  function clearAllFilters() {
    setSearch("");
    setProjectId("");
    setSiteId("");
    setMilestoneId("");
    setReviewStatus("all");
    setVerificationStatus("all");
    setDuplicateStatus("all");
    router.replace("/manager/reviews", { scroll: false });
    void refreshFromServer({ projectId: "", siteId: "", milestoneId: "" });
  }

  const filteredItems = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return queue.items.filter((item) => {
      if (projectId && item.projectId !== projectId) return false;
      if (siteId && item.siteId !== siteId) return false;
      if (milestoneId && item.milestoneId !== milestoneId) return false;
      if (reviewStatus !== "all" && item.reviewStatus !== reviewStatus) {
        return false;
      }
      if (verificationStatus === "attention") {
        if (item.systemVerificationStatus === "passed") return false;
      } else if (
        verificationStatus !== "all" &&
        item.systemVerificationStatus !== verificationStatus
      ) {
        return false;
      }
      if (
        duplicateStatus !== "all" &&
        item.duplicateStatus !== duplicateStatus
      ) {
        return false;
      }
      if (q) {
        const matches =
          item.shortCode.toLowerCase().includes(q) ||
          item.projectName.toLowerCase().includes(q) ||
          item.siteName.toLowerCase().includes(q) ||
          item.milestoneTitle.toLowerCase().includes(q) ||
          item.workerName.toLowerCase().includes(q) ||
          item.workerEmail.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [
    queue.items,
    projectId,
    siteId,
    milestoneId,
    search,
    reviewStatus,
    verificationStatus,
    duplicateStatus,
  ]);

  const advancedFilterCount =
    (verificationStatus !== "all" ? 1 : 0) +
    (duplicateStatus !== "all" ? 1 : 0);

  const hasActiveFilters = Boolean(
    search.trim() ||
      projectId ||
      siteId ||
      milestoneId ||
      reviewStatus !== "all" ||
      verificationStatus !== "all" ||
      duplicateStatus !== "all"
  );

  return (
    <ManagerShell
      pageTitle="Evidence Review"
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={queue.counts.pendingReview}
      headerAction={
        <Button
          size="sm"
          variant="secondary"
          aria-label="Refresh"
          loading={loading}
          onClick={() => void refreshFromServer()}
          className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3"
        >
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Refresh</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* KPI Row (synced with Dashboard counts & acts as quick filter shortcuts) */}
        <section
          aria-label="Review summary metrics"
          className="grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => {
              setReviewStatus("pending_review");
              setVerificationStatus("all");
              setDuplicateStatus("all");
              syncUrlParams({ status: "pending_review", checks: "all" });
            }}
            className="text-left rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740] cursor-pointer"
          >
            <MetricCard
              label="Waiting for Review"
              value={queue.counts.pendingReview}
              subtext="Needs your decision"
              tone="warning"
              icon={<Clock className="h-4 w-4" />}
              className={cn(
                "manager-kpi-card-interactive manager-kpi-accent-amber flex h-full flex-col justify-between",
                reviewStatus === "pending_review" && verificationStatus === "all" && duplicateStatus === "all"
                  ? "border-[#102A43] ring-2 ring-[#102A43]/15"
                  : undefined
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setReviewStatus("all");
              setVerificationStatus("attention");
              setDuplicateStatus("all");
              setShowMoreFilters(true);
              syncUrlParams({ status: "all", checks: "attention" });
            }}
            className="text-left rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740] cursor-pointer"
          >
            <MetricCard
              label="Items to Check"
              value={queue.counts.verificationNeedsAttention}
              subtext={`${queue.counts.verificationFailed} failed · ${queue.counts.similarityFlagged} similar`}
              tone={queue.counts.verificationFailed > 0 ? "danger" : "warning"}
              icon={<ShieldAlert className="h-4 w-4" />}
              className={cn(
                "manager-kpi-card-interactive manager-kpi-accent-danger flex h-full flex-col justify-between",
                verificationStatus === "attention"
                  ? "border-[#102A43] ring-2 ring-[#102A43]/15"
                  : undefined
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setReviewStatus("all");
              setVerificationStatus("all");
              setDuplicateStatus("similar_match");
              setShowMoreFilters(true);
              syncUrlParams({ status: "all", checks: "all" });
            }}
            className="text-left rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740] cursor-pointer"
          >
            <MetricCard
              label="Similar Photos"
              value={queue.counts.similarityFlagged}
              subtext="Look closely before approving"
              tone="warning"
              icon={<AlertTriangle className="h-4 w-4" />}
              className={cn(
                "manager-kpi-card-interactive manager-kpi-accent-warning flex h-full flex-col justify-between",
                duplicateStatus === "similar_match"
                  ? "border-[#102A43] ring-2 ring-[#102A43]/15"
                  : undefined
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setReviewStatus("approved");
              setVerificationStatus("all");
              setDuplicateStatus("all");
              syncUrlParams({ status: "approved", checks: "all" });
            }}
            className="text-left rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4B740] cursor-pointer"
          >
            <MetricCard
              label="Approved"
              value={queue.counts.approved}
              subtext="Approved by manager"
              tone="verified"
              icon={<CheckCircle2 className="h-4 w-4" />}
              className={cn(
                "manager-kpi-card-interactive manager-kpi-accent-teal flex h-full flex-col justify-between",
                reviewStatus === "approved" && verificationStatus === "all" && duplicateStatus === "all"
                  ? "border-[#102A43] ring-2 ring-[#102A43]/15"
                  : undefined
              )}
            />
          </button>
        </section>

        {/* Status Quick-Tabs + Filters */}
        <section className="manager-section-panel space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Filter by review status"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  {
                    value: "pending_review",
                    label: "Waiting for approval",
                    count: queue.counts.pendingReview,
                  },
                  { value: "all", label: "All", count: queue.counts.total },
                  {
                    value: "approved",
                    label: "Approved",
                    count: queue.counts.approved,
                  },
                  {
                    value: "rejected",
                    label: "Needs retake",
                    count: queue.counts.rejected,
                  },
                  {
                    value: "superseded",
                    label: "Older photo",
                    count: queue.counts.superseded,
                  },
                ] as const
              ).map((tab) => {
                const active = reviewStatus === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setReviewStatus(tab.value);
                      syncUrlParams({ status: tab.value });
                    }}
                    className={cn(
                      "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                      active
                        ? "bg-[#102A43] text-white"
                        : "bg-[#F5F7FA] text-ink-secondary hover:bg-[#EDF2F7] hover:text-ink"
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "telemetry rounded-full px-1.5 py-0.5 text-xs",
                        active
                          ? "bg-[#F4B740] text-[#102A43]"
                          : "bg-white text-ink-muted"
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative flex h-10 items-center">
                <label className="sr-only" htmlFor="queue-search">
                  Search submissions
                </label>
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-[#627D98]"
                  aria-hidden="true"
                />
                <input
                  id="queue-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search submissions..."
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] pr-3 pl-9 text-xs font-medium text-[#102A43] placeholder:text-[#627D98] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="sr-only" htmlFor="filter-project">
                  Filter by project
                </label>
                <select
                  id="filter-project"
                  value={projectId}
                  onChange={(e) => handleProjectChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                >
                  <option value="">All Projects</option>
                  {queue.filters.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="sr-only" htmlFor="filter-site">
                  Filter by site
                </label>
                <select
                  id="filter-site"
                  value={siteId}
                  onChange={(e) => handleSiteChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                >
                  <option value="">All Sites</option>
                  {availableSites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="sr-only" htmlFor="filter-milestone">
                  Filter by task
                </label>
                <select
                  id="filter-milestone"
                  value={milestoneId}
                  onChange={(e) => handleMilestoneChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                >
                  <option value="">All Tasks</option>
                  {availableMilestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-expanded={showMoreFilters || advancedFilterCount > 0}
                  onClick={() => setShowMoreFilters((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334E68] transition-colors hover:bg-[#F1F5F9] hover:text-[#102A43] cursor-pointer"
                >
                  <Filter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {showMoreFilters || advancedFilterCount > 0
                      ? "Hide Filters"
                      : "More Filters"}
                  </span>
                  {advancedFilterCount > 0 && (
                    <span className="telemetry rounded-full bg-[#102A43] px-1.5 py-0.5 text-xs text-[#F4B740]">
                      {advancedFilterCount}
                    </span>
                  )}
                </button>
                {(hasActiveFilters || reviewStatus !== "all") && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex min-h-[38px] items-center rounded-lg px-2.5 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#E6F4F2]/70 cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <p className="text-xs font-medium text-[#486581]">
                Showing {filteredItems.length} of {queue.counts.total} submissions
              </p>
            </div>

            {(showMoreFilters || advancedFilterCount > 0) && (
              <div className="grid grid-cols-1 gap-3 border-t border-[#E6ECF2] pt-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="filter-verification"
                    className="mb-1.5 block text-xs font-semibold text-[#334E68]"
                  >
                    Warnings
                  </label>
                  <select
                    id="filter-verification"
                    value={verificationStatus}
                    onChange={(e) => {
                      const next = e.target.value as VerificationFilter;
                      setVerificationStatus(next);
                      syncUrlParams({ checks: next });
                    }}
                    className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                  >
                    <option value="all">All Results</option>
                    <option value="attention">Has warnings</option>
                    <option value="passed">Passed</option>
                    <option value="needs_review">Needs check</option>
                    <option value="failed">Failed</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="filter-duplicate"
                    className="mb-1.5 block text-xs font-semibold text-[#334E68]"
                  >
                    Repeat photos
                  </label>
                  <select
                    id="filter-duplicate"
                    value={duplicateStatus}
                    onChange={(e) =>
                      setDuplicateStatus(
                        e.target.value as "all" | DuplicateStatus
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#102A43] transition-colors hover:border-[#94A3B8] focus:border-[#102A43] focus:bg-white focus:outline-none"
                  >
                    <option value="all">All Checks</option>
                    <option value="exact_match">Same photo used before</option>
                    <option value="similar_match">Looks like an earlier photo</option>
                    <option value="none">No repeat found</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </section>

        {error && (
          <Alert tone="danger" title="Couldn't refresh submissions">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{error}</span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void refreshFromServer()}
              >
                Try Again
              </Button>
            </div>
          </Alert>
        )}

        {/* Loading, Empty, or Queue Results */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title={
              queue.items.length === 0
                ? "No submissions yet"
                : "No matching submissions"
            }
            description={
              queue.items.length === 0
                ? "Once assigned workers send site photos, they will appear here for review."
                : reviewStatus === "pending_review" && queue.counts.total > 0
                ? "Everything in this view has already been reviewed. Switch to All to see past decisions."
                : "Try adjusting your search or clearing filters."
            }
            action={
              queue.items.length === 0 ? (
                <Link
                  href="/manager/projects"
                  className="inline-flex items-center justify-center rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
                >
                  Open Projects &amp; Sites
                </Link>
              ) : (
                <Button size="sm" variant="secondary" onClick={clearAllFilters}>
                  Show All Submissions
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* Desktop / Tablet Table (fits cleanly at 1280px without clipping Action button) */}
            <div className="manager-section-panel hidden overflow-x-auto lg:block">
              <table className="w-full table-auto border-collapse text-left text-sm">
                <thead className="border-b border-[#CBD5E1] bg-[#F8FAFC]">
                  <tr>
                    <th
                      scope="col"
                      className="px-4 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Milestone &amp; Project
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Worker
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Automated Checks
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Photo Reuse
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-xs font-bold tracking-[0.03em] text-[#486581] uppercase"
                    >
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6ECF2]">
                  {filteredItems.map((item) => {
                    const gpsDetail =
                      item.distanceFromSiteMeters !== null
                        ? formatHumanDistanceAway(
                            item.distanceFromSiteMeters,
                            item.siteRadiusMeters
                          )
                        : formatWorkerLocationLabel(item.locationStatus);

                    return (
                      <tr
                        key={item.submissionId}
                        className="transition-colors hover:bg-[#F8FAFC]"
                      >
                        <td className="min-w-[270px] max-w-[360px] px-4 py-3.5 align-top">
                          <Link
                            href={`/manager/reviews/${item.submissionId}`}
                            className="line-clamp-2 font-headline text-sm font-bold text-[#102A43] transition-colors hover:text-[#0F766E]"
                          >
                            {item.milestoneTitle}
                          </Link>
                          <p
                            title={`${item.projectName} · ${item.siteName}`}
                            className="mt-0.5 line-clamp-2 text-xs leading-snug text-[#486581]"
                          >
                            {item.projectName} · {item.siteName}
                          </p>
                          <p className="mt-1 telemetry whitespace-nowrap text-xs text-[#627D98]">
                            Upload #{item.attemptNumber} · #{item.shortCode}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <p className="whitespace-nowrap text-xs font-semibold text-[#102A43]">
                            {item.workerName}
                          </p>
                          <p className="mt-0.5 telemetry whitespace-nowrap text-xs text-[#627D98]">
                            <LocalDateTime iso={item.receivedAt} variant="shortDate" />
                          </p>
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <SystemVerificationPill
                              status={item.systemVerificationStatus}
                            />
                            <span className="telemetry whitespace-nowrap text-xs text-[#486581]">
                              {gpsDetail}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <DuplicateStatusPill status={item.duplicateStatus} />
                            {item.duplicateStatus === "similar_match" &&
                              item.duplicateSimilarityPercent !== null && (
                                <span className="telemetry text-xs text-[var(--status-warning-ink)]">
                                  {item.duplicateSimilarityPercent}% visual match
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <SubmissionReviewStatusPill status={item.reviewStatus} />
                        </td>
                        <td className="px-4 py-3.5 text-right align-top">
                          <Link
                            href={`/manager/reviews/${item.submissionId}`}
                            className={cn(
                              "inline-flex min-h-[38px] whitespace-nowrap items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
                              item.reviewStatus === "pending_review"
                                ? "manager-btn-amber"
                                : "border border-[#CBD5E1] bg-white text-[#102A43] hover:bg-[#F1F5F9]"
                            )}
                          >
                            <span>
                              {item.reviewStatus === "pending_review"
                                ? "Review"
                                : "View"}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tablet & Mobile Card Stack (prevents cramped horizontal scrolling below lg) */}
            <div className="flex flex-col gap-3 lg:hidden">
              {filteredItems.map((item) => {
                const gpsDetail =
                  item.distanceFromSiteMeters !== null
                    ? formatHumanDistanceAway(
                        item.distanceFromSiteMeters,
                        item.siteRadiusMeters
                      )
                    : formatWorkerLocationLabel(item.locationStatus);

                return (
                  <article
                    key={item.submissionId}
                    className="manager-review-card flex flex-col justify-between"
                  >
                    <div className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-accent">
                            {item.projectName} · {item.siteName}
                          </p>
                          <h2 className="mt-0.5 text-sm font-semibold text-ink">
                            {item.milestoneTitle}
                          </h2>
                          <p className="telemetry text-xs text-ink-muted">
                            Attempt #{item.attemptNumber} · #{item.shortCode} ·{" "}
                            {item.workerName}
                          </p>
                        </div>
                        <SubmissionReviewStatusPill status={item.reviewStatus} />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <SystemVerificationPill
                          status={item.systemVerificationStatus}
                          detail={gpsDetail}
                        />
                        <DuplicateStatusPill status={item.duplicateStatus} />
                      </div>
                    </div>

                    <div className="manager-review-card-footer flex items-center justify-between px-4 py-3">
                      <LocalDateTime
                        iso={item.receivedAt}
                        variant="dateTime"
                        className="telemetry text-xs text-ink-muted"
                      />
                      <Link
                        href={`/manager/reviews/${item.submissionId}`}
                        className={cn(
                          "inline-flex min-h-[38px] items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold",
                          item.reviewStatus === "pending_review"
                            ? "manager-btn-amber"
                            : "manager-btn-navy"
                        )}
                      >
                        <span>
                          {item.reviewStatus === "pending_review"
                            ? "Review Submission"
                            : "View Details"}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </ManagerShell>
  );
}
