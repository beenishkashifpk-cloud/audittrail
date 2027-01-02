"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Flag,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  EmptyState,
  Input,
  LocalDateTime,
  MilestoneStatusPill,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import {
  ManagerActionButton,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import {
  formatPenaltyRuleFieldLabel,
  getMissingPenaltyRuleFields,
} from "@/lib/domain/state-machine";
import {
  classifyMilestoneDeadline,
  formatDeadlineStatusLabel,
  type DeadlineStatus,
} from "@/lib/domain/manager-dashboard";
import { APPROVED_CHUNK6_BASELINE_RULES } from "@/lib/domain/penalties";
import {
  formatProjectRoleLabel,
  formatProjectStatusLabel,
  pluralize,
} from "@/lib/domain/manager-labels";
import type {
  Milestone,
  Project,
  ProjectPolicy,
  ProjectRole,
  Site,
} from "@/lib/domain/types";

export interface ProjectMemberRow {
  id: string;
  userId: string;
  role: ProjectRole;
  fullName: string;
  email: string;
}

export interface AssignmentRow {
  id: string;
  milestoneId: string;
  workerId: string;
}

export interface ProjectWorkspaceClientProps {
  userName: string;
  userEmail: string;
  currentUserId: string;
  authorizedRoles: string[];
  pendingReviewCount?: number;
  project: Project;
  policy: ProjectPolicy | null;
  sites: Site[];
  milestones: Milestone[];
  members: ProjectMemberRow[];
  assignments: AssignmentRow[];
  showAiInsights?: boolean;
  loadError?: boolean;
}

const subscribeNow = () => () => {};
const getClientMinuteMs = () => Math.floor(Date.now() / 60_000) * 60_000;
const getServerMinuteMs = () => null;

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Karachi",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
];

type WorkspaceSectionId = "sites" | "milestones" | "workers" | "settings";

const DEADLINE_BADGE_TONE: Record<DeadlineStatus, "danger" | "warning" | "neutral"> = {
  overdue: "danger",
  due_soon: "warning",
  upcoming: "neutral",
};

const SIMILARITY_PRESETS = [
  { label: "Off (Exact only)", value: "" },
  { label: "Strict (≤ 4)", value: "4" },
  { label: "Balanced (≤ 8)", value: "8" },
  { label: "Broad (≤ 12)", value: "12" },
] as const;

export function ProjectWorkspaceClient({
  userName,
  userEmail,
  currentUserId,
  authorizedRoles,
  pendingReviewCount = 0,
  project,
  policy,
  sites,
  milestones,
  members,
  assignments,
  showAiInsights = false,
  loadError = false,
}: ProjectWorkspaceClientProps) {
  const router = useRouter();
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);

  // Active section highlight for sticky anchor navigation
  const [activeSection, setActiveSection] =
    React.useState<WorkspaceSectionId>("sites");
  const manualSectionUntilRef = React.useRef<number>(0);
  const [confirmEnforcementOpen, setConfirmEnforcementOpen] =
    React.useState(false);
  const { succeeded: siteSaved, markSuccess: markSiteSaved } =
    useTransientSuccess();
  const { succeeded: memberAdded, markSuccess: markMemberAdded } =
    useTransientSuccess();
  const { succeeded: photoPolicySaved, markSuccess: markPhotoPolicySaved } =
    useTransientSuccess();
  const { succeeded: delayPolicySaved, markSuccess: markDelayPolicySaved } =
    useTransientSuccess();

  React.useEffect(() => {
    const ids: WorkspaceSectionId[] = policy
      ? ["sites", "milestones", "workers", "settings"]
      : ["sites", "milestones", "workers"];

    const syncHash = () => {
      const hash = window.location.hash.replace("#", "") as WorkspaceSectionId;
      if (ids.includes(hash)) {
        manualSectionUntilRef.current = Date.now() + 700;
        setActiveSection(hash);
      }
    };
    const timer = window.setTimeout(syncHash, 0);
    window.addEventListener("hashchange", syncHash);

    if (typeof IntersectionObserver === "undefined") {
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener("hashchange", syncHash);
      };
    }
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) {
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener("hashchange", syncHash);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < manualSectionUntilRef.current) return;
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const topId = visible[0]?.target.id as WorkspaceSectionId | undefined;
        if (topId && ids.includes(topId)) {
          setActiveSection(topId);
        }
      },
      { rootMargin: "-110px 0px -55% 0px", threshold: 0.05 }
    );
    for (const el of elements) observer.observe(el);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", syncHash);
      observer.disconnect();
    };
  }, [policy]);

  // Client-only snapshot so overdue pills never cause hydration mismatches
  const nowMs = React.useSyncExternalStore(
    subscribeNow,
    getClientMinuteMs,
    getServerMinuteMs
  );

  // Site form state (create or edit)
  const [editingSiteId, setEditingSiteId] = React.useState<string | null>(null);
  const [siteName, setSiteName] = React.useState("");
  const [siteAddress, setSiteAddress] = React.useState("");
  const [siteLat, setSiteLat] = React.useState("");
  const [siteLon, setSiteLon] = React.useState("");
  const [siteRadius, setSiteRadius] = React.useState("");
  const [siteTimezone, setSiteTimezone] = React.useState("Asia/Karachi");
  const [siteSaving, setSiteSaving] = React.useState(false);
  const [siteError, setSiteError] = React.useState<string | null>(null);

  // Milestone modal state (create or edit)
  const [milestoneOpen, setMilestoneOpen] = React.useState(false);
  const [editingMilestoneId, setEditingMilestoneId] = React.useState<string | null>(
    null
  );
  const [mSiteId, setMSiteId] = React.useState(sites[0]?.id ?? "");
  const [mTitle, setMTitle] = React.useState("");
  const [mDescription, setMDescription] = React.useState("");
  const [mDueAt, setMDueAt] = React.useState("");
  const [mSaving, setMSaving] = React.useState(false);
  const [milestoneError, setMilestoneError] = React.useState<string | null>(null);

  // Add Member form state
  const [memberEmail, setMemberEmail] = React.useState("");
  const [memberRole, setMemberRole] = React.useState<ProjectRole>("worker");
  const [memberSaving, setMemberSaving] = React.useState(false);
  const [removingMember, setRemovingMember] = React.useState<ProjectMemberRow | null>(null);
  const [removeError, setRemoveError] = React.useState<string | null>(null);

  // Policy saving state
  const [policySaving, setPolicySaving] = React.useState(false);
  const [dupScope, setDupScope] = React.useState<"project" | "global">(
    policy?.duplicate_check_scope ?? "project"
  );
  const [phashThresholdInput, setPhashThresholdInput] = React.useState<string>(
    policy?.phash_hamming_threshold !== null &&
      policy?.phash_hamming_threshold !== undefined
      ? String(policy.phash_hamming_threshold)
      : ""
  );

  // Delay & weather settings state (project-editable)
  const [penaltyCurrencyInput, setPenaltyCurrencyInput] = React.useState(
    policy?.penalty_currency ?? ""
  );
  const [penaltyRateInput, setPenaltyRateInput] = React.useState(
    policy?.penalty_rate_per_day !== null &&
      policy?.penalty_rate_per_day !== undefined
      ? String(policy.penalty_rate_per_day)
      : ""
  );
  const [penaltyCapInput, setPenaltyCapInput] = React.useState(
    policy?.penalty_max_cap !== null && policy?.penalty_max_cap !== undefined
      ? String(policy.penalty_max_cap)
      : ""
  );
  const [rainVariableInput, setRainVariableInput] = React.useState<
    "precipitation_sum" | "rain_sum" | ""
  >(policy?.rain_weather_variable ?? "");
  const [rainThresholdInput, setRainThresholdInput] = React.useState(
    policy?.rain_threshold_mm !== null &&
      policy?.rain_threshold_mm !== undefined
      ? String(policy.rain_threshold_mm)
      : ""
  );
  const [lagPolicyInput, setLagPolicyInput] = React.useState<
    "manual_review" | "provisional_forecast"
  >(policy?.weather_archive_lag_policy ?? "manual_review");
  const [deadlineDayModeInput, setDeadlineDayModeInput] = React.useState<
    "calendar_days" | "working_days" | ""
  >(policy?.deadline_day_mode ?? "");
  const [resubmissionClockInput, setResubmissionClockInput] = React.useState<
    "first_submission" | "final_approved_submission" | ""
  >(policy?.resubmission_clock_policy ?? "");
  const [graceHoursInput, setGraceHoursInput] = React.useState(
    policy?.grace_period_hours !== null &&
      policy?.grace_period_hours !== undefined
      ? String(policy.grace_period_hours)
      : ""
  );

  const workers = members.filter((m) => m.role === "worker");
  const siteNameById = new Map(sites.map((s) => [s.id, s.name]));
  const missingPenaltyFields = policy ? getMissingPenaltyRuleFields(policy) : [];
  const approvedCount = milestones.filter((m) => m.status === "approved").length;
  const completionPct =
    milestones.length > 0
      ? Math.round((approvedCount / milestones.length) * 100)
      : 0;

  const resetSiteForm = () => {
    setEditingSiteId(null);
    setSiteName("");
    setSiteAddress("");
    setSiteLat("");
    setSiteLon("");
    setSiteRadius("");
    setSiteTimezone("Asia/Karachi");
    setSiteError(null);
  };

  const startEditSite = (site: Site) => {
    setEditingSiteId(site.id);
    setSiteName(site.name);
    setSiteAddress(site.address ?? "");
    setSiteLat(String(site.latitude));
    setSiteLon(String(site.longitude));
    setSiteRadius(String(site.radius_meters));
    setSiteTimezone(site.timezone);
    setSiteError(null);
    setFeedback(null);
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setSiteError("Location access is not available on this device.");
      return;
    }
    setSiteError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSiteLat(pos.coords.latitude.toFixed(6));
        setSiteLon(pos.coords.longitude.toFixed(6));
      },
      () => {
        setSiteError(
          "Could not get your current location. Enter latitude and longitude manually instead."
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  async function handleSaveSite(e: React.FormEvent) {
    e.preventDefault();
    if (siteSaving) return;
    setFeedback(null);
    setSiteError(null);

    if (siteName.trim().length < 2) {
      setSiteError("Site name must be at least 2 characters.");
      return;
    }

    const latitude = Number(siteLat);
    const longitude = Number(siteLon);
    const radiusMeters = Number(siteRadius);

    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters <= 0 ||
      radiusMeters > 50000
    ) {
      setSiteError(
        "Enter valid latitude (-90 to 90), longitude (-180 to 180), and allowed distance between 1 and 50,000 meters."
      );
      return;
    }

    setSiteSaving(true);
    try {
      const url = editingSiteId
        ? `/api/projects/${project.id}/sites/${editingSiteId}`
        : `/api/projects/${project.id}/sites`;
      const method = editingSiteId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: siteName.trim(),
          address: siteAddress.trim() || null,
          latitude,
          longitude,
          radiusMeters,
          timezone: siteTimezone,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setSiteError(json?.message ?? "Could not save this site. Please try again.");
        return;
      }

      setFeedback({
        tone: "success",
        message: editingSiteId
          ? "Site details updated and saved to project history."
          : "New site added to this project.",
      });
      markSiteSaved();
      resetSiteForm();
      router.refresh();
    } catch {
      setSiteError("Network error while saving site. Please try again.");
    } finally {
      setSiteSaving(false);
    }
  }

  function openCreateMilestoneModal() {
    setEditingMilestoneId(null);
    setMSiteId(sites[0]?.id ?? "");
    setMTitle("");
    setMDescription("");
    setMDueAt("");
    setMilestoneError(null);
    setMilestoneOpen(true);
  }

  function openEditMilestoneModal(m: Milestone) {
    setEditingMilestoneId(m.id);
    setMSiteId(m.site_id);
    setMTitle(m.title);
    setMDescription(m.description ?? "");
    const dt = new Date(m.due_at);
    if (!Number.isNaN(dt.getTime())) {
      const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60_000)
        .toISOString()
        .slice(0, 16);
      setMDueAt(localIso);
    } else {
      setMDueAt("");
    }
    setMilestoneError(null);
    setMilestoneOpen(true);
  }

  async function handleSaveMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (mSaving) return;
    setFeedback(null);
    setMilestoneError(null);

    if (!editingMilestoneId && !mSiteId) {
      setMilestoneError("Add at least one site before creating a milestone.");
      return;
    }
    if (mTitle.trim().length < 2) {
      setMilestoneError("Milestone title must be at least 2 characters.");
      return;
    }
    if (!mDueAt) {
      setMilestoneError("Choose a due date and time.");
      return;
    }

    setMSaving(true);
    try {
      const dueIso = new Date(mDueAt).toISOString();
      const url = editingMilestoneId
        ? `/api/projects/${project.id}/milestones/${editingMilestoneId}`
        : `/api/projects/${project.id}/milestones`;
      const method = editingMilestoneId ? "PATCH" : "POST";
      const payload = editingMilestoneId
        ? {
            title: mTitle.trim(),
            description: mDescription.trim() || null,
            dueAt: dueIso,
          }
        : {
            siteId: mSiteId,
            title: mTitle.trim(),
            description: mDescription.trim() || null,
            dueAt: dueIso,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setMilestoneError(
          json?.message ??
            (editingMilestoneId
              ? "Could not update milestone. Please try again."
              : "Could not create milestone. Please try again.")
        );
        return;
      }
      setEditingMilestoneId(null);
      setMTitle("");
      setMDescription("");
      setMDueAt("");
      setMilestoneError(null);
      setMilestoneOpen(false);
      setFeedback({
        tone: "success",
        message: editingMilestoneId ? "Milestone updated." : "Milestone added.",
      });
      router.refresh();
    } catch {
      setMilestoneError(
        editingMilestoneId
          ? "Network error while updating milestone. Please try again."
          : "Network error while creating milestone. Please try again."
      );
    } finally {
      setMSaving(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (memberSaving) return;
    setFeedback(null);
    setMemberSaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: memberEmail.trim(),
          role: memberRole,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message:
            json?.message ?? "Could not add team member. Confirm they have an account first.",
        });
        return;
      }
      setMemberEmail("");
      markMemberAdded();
      setFeedback({
        tone: "success",
        message: `Added ${json.data?.profile?.full_name ?? memberEmail} as ${formatProjectRoleLabel(memberRole)}.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while adding team member. Please try again.",
      });
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleRemoveMemberConfirm() {
    if (!removingMember || memberSaving) return;
    setMemberSaving(true);
    setRemoveError(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/members?userId=${encodeURIComponent(
          removingMember.userId
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setRemoveError(
          json?.message ?? "Could not remove this team member. Please try again."
        );
        return;
      }
      setRemovingMember(null);
      setRemoveError(null);
      setFeedback({ tone: "success", message: "Team member removed." });
      router.refresh();
    } catch {
      setRemoveError("Network error while removing team member. Please try again.");
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleAssignWorker(milestoneId: string, workerId: string) {
    if (!workerId) return;
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/milestones/${milestoneId}/assignments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workerId }),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Could not assign worker. Please try again.",
        });
        return;
      }
      setFeedback({ tone: "success", message: "Worker assigned to milestone." });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while assigning worker. Please try again.",
      });
    }
  }

  async function handleRevokeWorker(milestoneId: string, workerId: string) {
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/milestones/${milestoneId}/assignments?workerId=${encodeURIComponent(
          workerId
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Could not remove worker assignment.",
        });
        return;
      }
      setFeedback({ tone: "success", message: "Worker unassigned from milestone." });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while removing worker assignment.",
      });
    }
  }

  async function handleTogglePolicyField(
    field:
      | "allow_manager_self_approval"
      | "client_can_view_gps"
      | "client_can_view_duplicate_flags"
      | "client_can_view_penalties"
      | "penalty_enforcement_enabled",
    nextValue: boolean
  ) {
    if (policySaving) return;
    setFeedback(null);
    setPolicySaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/policies`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message:
            json?.message ?? "Could not update this setting right now.",
        });
        return;
      }
      setFeedback({ tone: "success", message: "Project setting saved." });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while saving setting. Please try again.",
      });
    } finally {
      setPolicySaving(false);
    }
  }

  async function handleSaveDuplicatePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (policySaving) return;
    setFeedback(null);
    const trimmed = phashThresholdInput.trim();
    const parsedThreshold = trimmed === "" ? null : Number(trimmed);
    if (
      parsedThreshold !== null &&
      (!Number.isInteger(parsedThreshold) ||
        parsedThreshold < 0 ||
        parsedThreshold > 64)
    ) {
      setFeedback({
        tone: "danger",
        message:
          "Similarity sensitivity must be left blank or set to a whole number between 0 and 64.",
      });
      return;
    }

    setPolicySaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/policies`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          duplicate_check_scope: dupScope,
          phash_hamming_threshold: parsedThreshold,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Could not save photo check settings.",
        });
        return;
      }
      markPhotoPolicySaved();
      setFeedback({
        tone: "success",
        message: "Photo reuse settings saved.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while saving photo check settings.",
      });
    } finally {
      setPolicySaving(false);
    }
  }

  function handleApplyApprovedWeatherBaseline() {
    setRainVariableInput(APPROVED_CHUNK6_BASELINE_RULES.rain_weather_variable);
    setRainThresholdInput(String(APPROVED_CHUNK6_BASELINE_RULES.rain_threshold_mm));
    setLagPolicyInput(APPROVED_CHUNK6_BASELINE_RULES.weather_archive_lag_policy);
    setDeadlineDayModeInput(APPROVED_CHUNK6_BASELINE_RULES.deadline_day_mode);
    setResubmissionClockInput(
      APPROVED_CHUNK6_BASELINE_RULES.resubmission_clock_policy
    );
    setGraceHoursInput(String(APPROVED_CHUNK6_BASELINE_RULES.grace_period_hours));
  }

  async function handleSaveWeatherPenaltyRules(e: React.FormEvent) {
    e.preventDefault();
    if (policySaving) return;
    setFeedback(null);

    const parsedRate =
      penaltyRateInput.trim() === "" ? null : Number(penaltyRateInput);
    const parsedCap =
      penaltyCapInput.trim() === "" ? null : Number(penaltyCapInput);
    const parsedRainMm =
      rainThresholdInput.trim() === "" ? null : Number(rainThresholdInput);
    const parsedGrace =
      graceHoursInput.trim() === "" ? null : Number(graceHoursInput);

    if (
      (parsedRate !== null && (!Number.isFinite(parsedRate) || parsedRate < 0)) ||
      (parsedCap !== null && (!Number.isFinite(parsedCap) || parsedCap < 0)) ||
      (parsedRainMm !== null &&
        (!Number.isFinite(parsedRainMm) || parsedRainMm < 0)) ||
      (parsedGrace !== null &&
        (!Number.isInteger(parsedGrace) || parsedGrace < 0 || parsedGrace > 720))
    ) {
      setFeedback({
        tone: "danger",
        message:
          "Enter valid non-negative numbers for daily rate, maximum cap, rainfall threshold, and grace hours.",
      });
      return;
    }

    setPolicySaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/policies`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          penalty_currency: penaltyCurrencyInput.trim() || null,
          penalty_rate_per_day: parsedRate,
          penalty_max_cap: parsedCap,
          rain_weather_variable: rainVariableInput || null,
          rain_threshold_mm: parsedRainMm,
          weather_archive_lag_policy: lagPolicyInput,
          deadline_day_mode: deadlineDayModeInput || null,
          resubmission_clock_policy: resubmissionClockInput || null,
          grace_period_hours: parsedGrace,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Could not save delay and weather rules.",
        });
        return;
      }
      markDelayPolicySaved();
      setFeedback({
        tone: "success",
        message:
          "Delay and weather settings saved. Use the button above when you are ready to turn enforcement on.",
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "danger",
        message: "Network error while saving delay and weather settings.",
      });
    } finally {
      setPolicySaving(false);
    }
  }

  return (
    <ManagerShell
      pageTitle={project.name}
      userName={userName}
      userEmail={userEmail}
      authorizedRoles={authorizedRoles}
      pendingReviewCount={pendingReviewCount}
      headerAction={
        <ManagerActionButton
          size="sm"
          tone="amber"
          beam
          shimmer
          magnetic
          aria-label="New Milestone"
          className="min-h-[38px] min-w-[38px] px-2.5 sm:min-h-[40px] sm:px-3.5"
          disabled={sites.length === 0}
          onClick={openCreateMilestoneModal}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">New Milestone</span>
        </ManagerActionButton>
      }
    >
      <div className="flex flex-col gap-6">
        {loadError && (
          <Alert tone="danger" title="Some Information Couldn't Load">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Some project details could not be loaded right now. Try
                refreshing in a moment.
              </span>
              <ManagerActionButton
                tone="glass"
                size="sm"
                onClick={() => router.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </ManagerActionButton>
            </div>
          </Alert>
        )}

        {/* Top Breadcrumb + Summary Strip */}
        <section className="rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/manager/projects"
              className="-mx-1.5 manager-btn-tertiary min-h-[34px] gap-1.5 rounded-lg px-2 text-xs font-semibold text-ink-secondary hover:bg-[#F1F5F9] hover:text-ink"
            >
              <ArrowLeft
                className="manager-arrow-left h-3.5 w-3.5"
                aria-hidden="true"
              />
              <span>Back to Projects</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              {showAiInsights && (
                <Link
                  href={`/manager?projectId=${project.id}&tab=brief#project-intelligence`}
                  className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border-[#99DFD7] bg-[#E6F4F2]/90 px-3 py-1 text-xs font-semibold text-[#0B5F59] hover:border-[#0F766E] hover:bg-[#D5EEE9]"
                >
                  <span>AI Brief &amp; Weekly Report</span>
                  <ArrowRight
                    className="manager-arrow-right h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                </Link>
              )}
              {project.code && (
                <span className="telemetry rounded-md bg-subtle px-2 py-0.5 text-xs text-ink-secondary">
                  {project.code}
                </span>
              )}
              <Badge
                tone={
                  project.status === "active"
                    ? "verified"
                    : project.status === "completed"
                    ? "info"
                    : "neutral"
                }
              >
                {formatProjectStatusLabel(project.status)}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              {project.description && (
                <p className="max-w-2xl text-sm text-ink-secondary">
                  {project.description}
                </p>
              )}
              <div className="max-w-md space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink-secondary">
                    {approvedCount} of {pluralize(milestones.length, "milestone")} approved
                  </span>
                  <span className="telemetry font-semibold text-ink">
                    {completionPct}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Project completion"
                  aria-valuenow={completionPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-subtle"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      completionPct === 100 && milestones.length > 0
                        ? "bg-[#0F766E]"
                        : "bg-[#102A43]"
                    }`}
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
              </div>
            </div>

            <nav
              aria-label="Project workspace sections"
              className="flex flex-wrap items-center gap-2 text-xs"
            >
              {(
                [
                  { id: "sites", label: `Sites (${sites.length})` },
                  { id: "milestones", label: `Milestones (${milestones.length})` },
                  { id: "workers", label: `Team (${members.length})` },
                  ...(policy ? [{ id: "settings", label: "Settings" }] : []),
                ] as ReadonlyArray<{ id: WorkspaceSectionId; label: string }>
              ).map((sec) => {
                const isCurrent = activeSection === sec.id;
                return (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    aria-current={isCurrent ? "location" : undefined}
                    onClick={() => {
                      manualSectionUntilRef.current = Date.now() + 700;
                      setActiveSection(sec.id);
                    }}
                    className={`manager-chip inline-flex min-h-[38px] items-center rounded-lg border px-3 py-1.5 font-semibold ${
                      isCurrent
                        ? "border-[#102A43] bg-[#102A43] text-white shadow-xs"
                        : "border-border bg-canvas/90 text-[#102A43] hover:border-[#102A43] hover:bg-[#EDF2F7]"
                    }`}
                  >
                    {sec.label}
                  </a>
                );
              })}
            </nav>
          </div>
        </section>

        {feedback && <Alert tone={feedback.tone}>{feedback.message}</Alert>}

        {/* Section 1: Project Sites */}
        <section id="sites" className="grid grid-cols-1 gap-6 scroll-mt-24 lg:grid-cols-12">
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-7">
            <div>
              <h2 className="font-headline text-lg font-semibold text-ink">
                Project Sites
              </h2>
              <p className="text-xs text-ink-secondary">
                Set each site&apos;s location and how close photos must be taken.
              </p>
            </div>

            {sites.length === 0 ? (
              <EmptyState
                icon={<MapPin className="h-5 w-5" />}
                title="No sites added yet"
                description="Add a site using the form on the right so you can create milestones and check photo locations."
                className="py-8"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[440px] border-collapse text-left text-sm lg:min-w-0">
                  <thead className="border-b border-slate-200/80 bg-canvas/80">
                    <tr>
                      <th scope="col" className="px-2.5 py-2.5 text-xs font-semibold text-ink-secondary">
                        Site
                      </th>
                      <th scope="col" className="px-2.5 py-2.5 text-xs font-semibold text-ink-secondary">
                        Coordinates
                      </th>
                      <th scope="col" className="px-2.5 py-2.5 text-xs font-semibold text-ink-secondary">
                        Distance
                      </th>
                      <th scope="col" className="px-2.5 py-2.5 text-right text-xs font-semibold text-ink-secondary">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80">
                    {sites.map((site) => (
                      <tr key={site.id}>
                        <td className="px-2.5 py-3">
                          <p className="font-semibold text-ink">{site.name}</p>
                          <p className="text-xs text-ink-muted">{site.timezone}</p>
                        </td>
                        <td className="px-2.5 py-3">
                          <span className="telemetry whitespace-nowrap text-xs text-ink-secondary">
                            {site.latitude.toFixed(4)}, {site.longitude.toFixed(4)}
                          </span>
                        </td>
                        <td className="px-2.5 py-3">
                          <span className="telemetry whitespace-nowrap text-xs font-semibold text-verified">
                            {site.radius_meters}m
                          </span>
                        </td>
                        <td className="px-2.5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => startEditSite(site)}
                            className="manager-btn-tertiary min-h-[34px] px-2.5 text-xs text-[#0F766E] hover:bg-[#E6F4F2]/80 cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold text-ink">
                  {editingSiteId ? "Edit Site" : "Add Site"}
                </h2>
                <button
                  type="button"
                  onClick={handleUseBrowserGps}
                  className="manager-btn-glass backdrop-blur-[8px] inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[#0F766E] cursor-pointer"
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  Use My Location
                </button>
              </div>
              <p className="text-xs text-ink-muted">
                Use My Location reads your device&apos;s current GPS coordinates
                — it does not look up an address automatically.
              </p>
            </div>

            <form onSubmit={handleSaveSite} className="space-y-3.5">
              {siteError && <Alert tone="danger">{siteError}</Alert>}
              <Input
                label="Site Name"
                required
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. North Wing Solar Roof"
              />
              <Input
                label="Address or Notes (Optional)"
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                placeholder="e.g. Block 4, Industrial Park"
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Latitude"
                  required
                  type="number"
                  step="any"
                  telemetry
                  value={siteLat}
                  onChange={(e) => setSiteLat(e.target.value)}
                  placeholder="33.6844"
                />
                <Input
                  label="Longitude"
                  required
                  type="number"
                  step="any"
                  telemetry
                  value={siteLon}
                  onChange={(e) => setSiteLon(e.target.value)}
                  placeholder="73.0479"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Photo Submission Distance (m)"
                  required
                  type="number"
                  min={1}
                  max={50000}
                  step="any"
                  telemetry
                  value={siteRadius}
                  onChange={(e) => setSiteRadius(e.target.value)}
                  placeholder="e.g. 150"
                  hint="How close workers must be to take a photo."
                />
                <Select
                  label="Time Zone"
                  value={siteTimezone}
                  onChange={(e) => setSiteTimezone(e.target.value)}
                  options={COMMON_TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <ManagerActionButton
                  type="submit"
                  tone="navy"
                  shimmer
                  fullWidth
                  loading={siteSaving}
                  loadingLabel={editingSiteId ? "Updating..." : "Saving..."}
                  succeeded={siteSaved}
                  successLabel="Site Saved"
                >
                  {editingSiteId ? "Update Site" : "Save Site"}
                </ManagerActionButton>
                {editingSiteId && (
                  <ManagerActionButton
                    tone="glass"
                    disabled={siteSaving}
                    onClick={resetSiteForm}
                  >
                    Cancel
                  </ManagerActionButton>
                )}
              </div>
            </form>
          </div>
        </section>

        {/* Section 2: Milestones & Project Team */}
        <section id="milestones" className="grid grid-cols-1 gap-6 scroll-mt-24 lg:grid-cols-12">
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Milestones &amp; Assigned Workers
                </h2>
                <p className="text-xs text-ink-secondary">
                  Track due dates and choose which workers can submit photos.
                </p>
              </div>
              <button
                type="button"
                disabled={sites.length === 0}
                onClick={() => {
                  setMSiteId(sites[0]?.id ?? "");
                  setMilestoneError(null);
                  setMilestoneOpen(true);
                }}
                className="manager-btn-glass backdrop-blur-[8px] min-h-[34px] shrink-0 rounded-lg px-2.5 text-xs font-semibold text-[#0F766E] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                + Add Milestone
              </button>
            </div>

            {milestones.length === 0 ? (
              <EmptyState
                icon={<Flag className="h-5 w-5" />}
                title="No milestones yet"
                description={
                  sites.length === 0
                    ? "Add a site above first, then create milestones with due dates and photo instructions."
                    : "Create milestones and assign workers from your project team."
                }
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-slate-200/80">
                {milestones.map((m) => {
                  const assignedIds = assignments
                    .filter((a) => a.milestoneId === m.id)
                    .map((a) => a.workerId);
                  const assignedWorkers = workers.filter((w) =>
                    assignedIds.includes(w.userId)
                  );
                  const unassignedWorkers = workers.filter(
                    (w) => !assignedIds.includes(w.userId)
                  );
                  const deadlineStatus =
                    nowMs !== null && m.status !== "approved"
                      ? classifyMilestoneDeadline(m.due_at, nowMs)
                      : null;

                  return (
                    <div key={m.id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">{m.title}</p>
                          <p className="text-xs text-ink-secondary">
                            {siteNameById.get(m.site_id) ?? "Site"}
                            {m.description ? ` · ${m.description}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <MilestoneStatusPill status={m.status} />
                          {deadlineStatus && (
                            <Badge tone={DEADLINE_BADGE_TONE[deadlineStatus]}>
                              {formatDeadlineStatusLabel(deadlineStatus)}
                            </Badge>
                          )}
                          <LocalDateTime
                            iso={m.due_at}
                            variant="shortDate"
                            prefix="Due "
                            className="telemetry text-xs text-ink-secondary"
                          />
                          <button
                            type="button"
                            onClick={() => openEditMilestoneModal(m)}
                            className="manager-btn-tertiary min-h-[32px] px-2 text-xs text-[#0F766E] hover:bg-[#E6F4F2]/80 cursor-pointer"
                          >
                            Edit
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {assignedWorkers.length === 0 ? (
                          <span className="text-xs text-ink-muted">
                            No workers assigned yet
                          </span>
                        ) : (
                          assignedWorkers.map((w) => (
                            <span
                              key={w.userId}
                              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink"
                            >
                              {w.fullName}
                              <button
                                type="button"
                                onClick={() => void handleRevokeWorker(m.id, w.userId)}
                                aria-label={`Unassign ${w.fullName}`}
                                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-[#FEECEB] hover:text-[#B42318] cursor-pointer"
                              >
                                &times;
                              </button>
                            </span>
                          ))
                        )}

                        {unassignedWorkers.length > 0 && (
                          <select
                            defaultValue=""
                            aria-label={`Assign worker to ${m.title}`}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val) {
                                void handleAssignWorker(m.id, val);
                                e.target.value = "";
                              }
                            }}
                            className="h-7 rounded-md border border-slate-200 bg-surface px-2 text-xs text-ink focus:border-accent focus:outline-none"
                          >
                            <option value="">+ Assign worker...</option>
                            {unassignedWorkers.map((w) => (
                              <option key={w.userId} value={w.userId}>
                                {w.fullName}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div
            id="workers"
            className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-card)] scroll-mt-24 lg:col-span-5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Project Team
                </h2>
                <p className="text-xs text-ink-secondary">
                  Assign people who already have an AuditTrail account (this does
                  not send email invitations).
                </p>
              </div>
              <Users className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </div>

            <form
              onSubmit={handleAddMember}
              className="space-y-3 rounded-lg border border-slate-200/80 bg-canvas p-3.5"
            >
              <p className="text-xs font-semibold text-ink">
                Add Team Member
              </p>
              <Input
                label="Email Address"
                type="email"
                required
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="teammate@company.com"
              />
              <Select
                label="Role"
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as ProjectRole)}
                options={[
                  { value: "worker", label: "Worker (Submits Photos)" },
                  { value: "client", label: "Client (View Only)" },
                  { value: "manager", label: "Manager (Full Access)" },
                ]}
              />
              <ManagerActionButton
                type="submit"
                tone="navy"
                size="sm"
                shimmer
                fullWidth
                loading={memberSaving}
                loadingLabel="Adding..."
                succeeded={memberAdded}
                successLabel="Member Added"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Add to Project
              </ManagerActionButton>
            </form>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-canvas/60 p-3 text-xs sm:grid-cols-3">
              <div>
                <p className="font-semibold text-[#102A43]">Worker</p>
                <p className="text-ink-muted">Uploads site photos</p>
              </div>
              <div>
                <p className="font-semibold text-[#0F766E]">Client</p>
                <p className="text-ink-muted">Views approved photos</p>
              </div>
              <div>
                <p className="font-semibold text-[#102A43]">Manager</p>
                <p className="text-ink-muted">Manages &amp; reviews</p>
              </div>
            </div>

            <div className="space-y-2.5">
              {members.map((m) => {
                const memberInitials = (m.fullName || "PM")
                  .trim()
                  .split(/\s+/)
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas/70 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#102A43] text-xs font-semibold text-[#F4B740]">
                      {memberInitials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {m.fullName}
                      </p>
                      <p className="truncate text-xs text-ink-muted">{m.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge
                      tone={
                        m.role === "manager"
                          ? "info"
                          : m.role === "worker"
                          ? "warning"
                          : "verified"
                      }
                    >
                      {formatProjectRoleLabel(m.role)}
                    </Badge>
                    {m.userId !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoveError(null);
                          setRemovingMember(m);
                        }}
                        className="manager-btn-danger-outline min-h-[34px] rounded-lg px-2.5 text-xs cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Project Settings */}
        {policy && (
          <section
            id="settings"
            className="rounded-xl border border-border bg-white p-5 shadow-[var(--shadow-card)] scroll-mt-24 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Project Settings
                </h2>
                <p className="text-xs text-ink-secondary">
                  Control client visibility, photo reuse checks, and optional delay rules.
                </p>
              </div>
              <Badge
                tone={policy.penalty_enforcement_enabled ? "verified" : "neutral"}
              >
                {policy.penalty_enforcement_enabled
                  ? "Late-Fee Rules Active"
                  : "Late-Fee Rules Off"}
              </Badge>
            </div>

            {missingPenaltyFields.length > 0 && (
              <Alert tone="info" title="Optional Setup for Late-Fee Rules">
                Complete these fields before turning on late-fee calculations:{" "}
                <span className="font-semibold">
                  {missingPenaltyFields
                    .map(formatPenaltyRuleFieldLabel)
                    .join(", ")}
                </span>
                .
              </Alert>
            )}

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-ink">
                1. Project Privacy
              </h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {(
                  [
                    {
                      field: "client_can_view_gps",
                      label: "Share Map Locations",
                      value: policy.client_can_view_gps,
                      note: "Let clients see exact site GPS coordinates",
                    },
                    {
                      field: "client_can_view_duplicate_flags",
                      label: "Share Photo Alerts",
                      value: policy.client_can_view_duplicate_flags,
                      note: "Let clients see duplicate photo alerts",
                    },
                    {
                      field: "client_can_view_penalties",
                      label: "Share Delay Figures",
                      value: policy.client_can_view_penalties,
                      note: "Let clients see delay and late-fee summaries",
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.field}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-canvas p-3.5"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-ink">{item.label}</p>
                      <p className="text-xs leading-relaxed text-ink-secondary">
                        {item.note}
                      </p>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/70 pt-2.5">
                      <span
                        className={`text-xs font-semibold ${
                          item.value ? "text-[#0F766E]" : "text-ink-muted"
                        }`}
                      >
                        {item.value ? "Enabled" : "Off"}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.value}
                        aria-label={`${item.label}: ${item.value ? "On" : "Off"}`}
                        disabled={policySaving}
                        onClick={() =>
                          void handleTogglePolicyField(item.field, !item.value)
                        }
                        className={`manager-switch cursor-pointer disabled:opacity-50 ${
                          item.value ? "bg-[#0F766E]" : "bg-[#BCCCDC]"
                        }`}
                      >
                        <span
                          className={`manager-switch-thumb ${
                            item.value ? "translate-x-[22px]" : "translate-x-[2px]"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. Evidence Checks */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-ink">
                2. Evidence Checks
              </h3>
              <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-canvas p-3.5 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-ink">
                    Manager Self-Approval
                  </p>
                  <p className="text-xs text-ink-secondary">
                    Keep off so another person reviews photos you upload.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-semibold ${
                      policy.allow_manager_self_approval
                        ? "text-[#0F766E]"
                        : "text-ink-muted"
                    }`}
                  >
                    {policy.allow_manager_self_approval ? "Enabled" : "Off"}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={policy.allow_manager_self_approval}
                    aria-label={`Manager Self-Approval: ${
                      policy.allow_manager_self_approval ? "On" : "Off"
                    }`}
                    disabled={policySaving}
                    onClick={() =>
                      void handleTogglePolicyField(
                        "allow_manager_self_approval",
                        !policy.allow_manager_self_approval
                      )
                    }
                    className={`manager-switch cursor-pointer disabled:opacity-50 ${
                      policy.allow_manager_self_approval
                        ? "bg-[#0F766E]"
                        : "bg-[#BCCCDC]"
                    }`}
                  >
                    <span
                      className={`manager-switch-thumb ${
                        policy.allow_manager_self_approval
                          ? "translate-x-[22px]"
                          : "translate-x-[2px]"
                      }`}
                    />
                  </button>
                </div>
              </div>

            <form
              onSubmit={handleSaveDuplicatePolicy}
              className="space-y-3 rounded-lg border border-slate-200/80 bg-canvas p-4"
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:items-end">
                <Select
                  label="Check for Reused Photos Across"
                  value={dupScope}
                  onChange={(e) =>
                    setDupScope(e.target.value as "project" | "global")
                  }
                  options={[
                    { value: "project", label: "This Project Only (Recommended)" },
                    { value: "global", label: "All Projects" },
                  ]}
                />
                <Input
                  label="Similar Photo Sensitivity (0–64)"
                  type="number"
                  min={0}
                  max={64}
                  step={1}
                  telemetry
                  value={phashThresholdInput}
                  onChange={(e) => setPhashThresholdInput(e.target.value)}
                  placeholder="Optional (leave blank)"
                  hint="Exact duplicates are always caught; lower numbers require a closer visual match."
                />
                <ManagerActionButton
                  type="submit"
                  tone="navy"
                  size="md"
                  shimmer
                  loading={policySaving}
                  loadingLabel="Saving..."
                  succeeded={photoPolicySaved}
                  successLabel="Settings Saved"
                >
                  Save Photo Settings
                </ManagerActionButton>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="font-medium text-ink-secondary">
                  Quick presets:
                </span>
                {SIMILARITY_PRESETS.map((preset) => {
                  const active = phashThresholdInput.trim() === preset.value;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setPhashThresholdInput(preset.value)}
                      className={`manager-chip min-h-[32px] rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                        active
                          ? "border-[#102A43] bg-[#102A43] text-white shadow-xs"
                          : "border-border bg-white text-ink-secondary hover:bg-subtle hover:text-ink"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </form>
            </div>

            {/* 3. Delay & Weather Rules + 4. Late-Fee Controls */}
            <form
              onSubmit={handleSaveWeatherPenaltyRules}
              className="space-y-5 rounded-lg border border-slate-200/80 bg-canvas p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    3. Delay &amp; Weather Rules
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    Set rainfall thresholds and grace-period rules used when checking weather delays.
                  </p>
                </div>
                <ManagerActionButton
                  size="sm"
                  tone="glass"
                  onClick={handleApplyApprovedWeatherBaseline}
                >
                  Use Recommended Defaults
                </ManagerActionButton>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Select
                  label="Weather Measurement"
                  value={rainVariableInput}
                  onChange={(e) =>
                    setRainVariableInput(
                      e.target.value as "precipitation_sum" | "rain_sum" | ""
                    )
                  }
                  options={[
                    { value: "", label: "Select measurement..." },
                    {
                      value: "precipitation_sum",
                      label: "All precipitation (Recommended)",
                    },
                    {
                      value: "rain_sum",
                      label: "Rain only",
                    },
                  ]}
                />
                <Input
                  label="Rain Exemption Limit (mm/day)"
                  type="number"
                  min={0}
                  step="0.1"
                  telemetry
                  value={rainThresholdInput}
                  onChange={(e) => setRainThresholdInput(e.target.value)}
                  placeholder="Recommended: 10.0"
                />
                <Select
                  label="When Recent Weather Is Pending"
                  value={lagPolicyInput}
                  onChange={(e) =>
                    setLagPolicyInput(
                      e.target.value as "manual_review" | "provisional_forecast"
                    )
                  }
                  options={[
                    {
                      value: "manual_review",
                      label: "Hold for manual check (Recommended)",
                    },
                    {
                      value: "provisional_forecast",
                      label: "Use recent forecast temporarily",
                    },
                  ]}
                />
                <Select
                  label="How Late Days Are Counted"
                  value={deadlineDayModeInput}
                  onChange={(e) =>
                    setDeadlineDayModeInput(
                      e.target.value as "calendar_days" | "working_days" | ""
                    )
                  }
                  options={[
                    { value: "", label: "Select day count..." },
                    {
                      value: "calendar_days",
                      label: "Calendar days (Recommended)",
                    },
                    { value: "working_days", label: "Working days" },
                  ]}
                />
                <Select
                  label="Count Completion Time From"
                  value={resubmissionClockInput}
                  onChange={(e) =>
                    setResubmissionClockInput(
                      e.target.value as
                        | "first_submission"
                        | "final_approved_submission"
                        | ""
                    )
                  }
                  options={[
                    { value: "", label: "Select timing rule..." },
                    {
                      value: "final_approved_submission",
                      label: "Final approved photo (Recommended)",
                    },
                    {
                      value: "first_submission",
                      label: "First photo sent",
                    },
                  ]}
                />
                <Input
                  label="Grace Period (Hours)"
                  type="number"
                  min={0}
                  max={720}
                  step={1}
                  telemetry
                  value={graceHoursInput}
                  onChange={(e) => setGraceHoursInput(e.target.value)}
                  placeholder="Recommended: 12"
                />
              </div>

              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      4. Late-Fee Controls
                    </h3>
                    <p className="text-xs text-ink-secondary">
                      Optional daily fee settings. Keep late fees off to check weather without applying any charges.
                    </p>
                  </div>
                  <ManagerActionButton
                    size="sm"
                    tone={policy.penalty_enforcement_enabled ? "glass" : "amber"}
                    shimmer
                    loading={policySaving}
                    loadingLabel="Updating..."
                    onClick={() => {
                      if (policy.penalty_enforcement_enabled) {
                        void handleTogglePolicyField(
                          "penalty_enforcement_enabled",
                          false
                        );
                      } else {
                        setConfirmEnforcementOpen(true);
                      }
                    }}
                  >
                    {policy.penalty_enforcement_enabled
                      ? "Turn Off Late Fees"
                      : "Turn On Late Fees"}
                  </ManagerActionButton>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    label="Currency"
                    value={penaltyCurrencyInput}
                    onChange={(e) =>
                      setPenaltyCurrencyInput(e.target.value.toUpperCase())
                    }
                    placeholder="e.g. PKR or USD"
                  />
                  <Input
                    label="Daily Late Amount"
                    type="number"
                    min={0}
                    step="0.01"
                    telemetry
                    value={penaltyRateInput}
                    onChange={(e) => setPenaltyRateInput(e.target.value)}
                    placeholder="e.g. 5000"
                  />
                  <Input
                    label="Maximum Cap (Optional)"
                    type="number"
                    min={0}
                    step="0.01"
                    telemetry
                    value={penaltyCapInput}
                    onChange={(e) => setPenaltyCapInput(e.target.value)}
                    placeholder="Optional limit"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Link
                  href={`/manager/penalties?projectId=${project.id}`}
                  className="-mx-1.5 manager-btn-tertiary min-h-[34px] gap-1.5 rounded-lg px-2 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F2]/80"
                >
                  <span>Open Delays &amp; Weather</span>
                  <ArrowRight
                    className="manager-arrow-right h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                </Link>
                <ManagerActionButton
                  type="submit"
                  tone="amber"
                  shimmer
                  size="md"
                  loading={policySaving}
                  loadingLabel="Saving..."
                  succeeded={delayPolicySaved}
                  successLabel="Rules Saved"
                >
                  Save Delay Rules
                </ManagerActionButton>
              </div>
            </form>
          </section>
        )}
      </div>

      {/* Create / Edit Milestone Modal */}
      <Modal
        open={milestoneOpen}
        onClose={() => {
          if (mSaving) return;
          setMilestoneError(null);
          setEditingMilestoneId(null);
          setMilestoneOpen(false);
        }}
        title={editingMilestoneId ? "Edit Milestone" : "Add Milestone"}
        description={
          editingMilestoneId
            ? "Update this milestone's title, due date, or photo instructions."
            : "Set a site deliverable, due date, and what the worker should photograph."
        }
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={mSaving}
              onClick={() => {
                setMilestoneError(null);
                setEditingMilestoneId(null);
                setMilestoneOpen(false);
              }}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              type="submit"
              form="create-milestone-form"
              tone="amber"
              shimmer
              loading={mSaving}
              loadingLabel="Saving..."
            >
              {editingMilestoneId ? "Save Changes" : "Save Milestone"}
            </ManagerActionButton>
          </>
        }
      >
        <form id="create-milestone-form" onSubmit={handleSaveMilestone} className="space-y-4">
          {milestoneError && <Alert tone="danger">{milestoneError}</Alert>}
          {!editingMilestoneId && (
            <Select
              label="Site"
              required
              value={mSiteId}
              onChange={(e) => setMSiteId(e.target.value)}
              options={sites.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.radius_meters}m allowed distance)`,
              }))}
            />
          )}
          <Input
            label="Milestone Title"
            required
            value={mTitle}
            onChange={(e) => setMTitle(e.target.value)}
            placeholder="e.g. Inverter Mounting & Grounding"
          />
          <Input
            label="Due Date & Time"
            required
            type="datetime-local"
            value={mDueAt}
            onChange={(e) => setMDueAt(e.target.value)}
          />
          <Textarea
            label="Photo Instructions (Optional)"
            value={mDescription}
            onChange={(e) => setMDescription(e.target.value)}
            placeholder="Describe what should be clearly visible in the submitted photo."
          />
        </form>
      </Modal>

      {/* Confirm Member Removal Modal */}
      <Modal
        open={Boolean(removingMember)}
        onClose={() => {
          if (memberSaving) return;
          setRemoveError(null);
          setRemovingMember(null);
        }}
        title="Remove Team Member?"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={memberSaving}
              onClick={() => {
                setRemoveError(null);
                setRemovingMember(null);
              }}
            >
              Cancel
            </ManagerActionButton>
            <ManagerActionButton
              tone="danger"
              loading={memberSaving}
              loadingLabel="Removing..."
              onClick={() => void handleRemoveMemberConfirm()}
            >
              Remove Member
            </ManagerActionButton>
          </>
        }
      >
        <div className="space-y-3">
          {removeError && <Alert tone="danger">{removeError}</Alert>}
          <div className="flex items-start gap-3 text-sm text-ink-secondary">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
            <p>
              Remove <span className="font-semibold text-ink">{removingMember?.fullName}</span>{" "}
              from this project? Past submissions and decisions stay saved.
            </p>
          </div>
        </div>
      </Modal>

      {/* Confirm Enabling Late-Fee Rules Modal */}
      <Modal
        open={confirmEnforcementOpen}
        onClose={() => !policySaving && setConfirmEnforcementOpen(false)}
        title="Turn On Late-Fee Calculations?"
        description="Please confirm before activating delay fee calculations for this project."
        maxWidthClass="max-w-md"
        footer={
          <>
            <ManagerActionButton
              tone="glass"
              disabled={policySaving}
              onClick={() => setConfirmEnforcementOpen(false)}
            >
              Keep Off
            </ManagerActionButton>
            <ManagerActionButton
              tone="amber"
              shimmer
              loading={policySaving}
              loadingLabel="Turning On..."
              onClick={() => {
                setConfirmEnforcementOpen(false);
                void handleTogglePolicyField("penalty_enforcement_enabled", true);
              }}
            >
              Turn On Late Fees
            </ManagerActionButton>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink-secondary">
          <p>
            Turning on late-fee rules activates daily delay calculations and
            weather checks using your saved settings. All required fields must be
            saved before the system will allow enforcement.
          </p>
          {missingPenaltyFields.length > 0 && (
            <Alert tone="warning" title="Missing Required Setup">
              Complete these fields first:{" "}
              <span className="font-semibold">
                {missingPenaltyFields
                  .map(formatPenaltyRuleFieldLabel)
                  .join(", ")}
              </span>
              .
            </Alert>
          )}
        </div>
      </Modal>
    </ManagerShell>
  );
}
