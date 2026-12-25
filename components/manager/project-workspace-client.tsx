"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Crosshair,
  Flag,
  MapPin,
  Plus,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { ManagerShell } from "@/components/layout";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  MilestoneStatusPill,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import {
  formatPenaltyRuleFieldLabel,
  getMissingPenaltyRuleFields,
} from "@/lib/domain/state-machine";
import { APPROVED_CHUNK6_BASELINE_RULES } from "@/lib/domain/penalties";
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
  project: Project;
  policy: ProjectPolicy | null;
  sites: Site[];
  milestones: Milestone[];
  members: ProjectMemberRow[];
  assignments: AssignmentRow[];
}

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Karachi",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
];

export function ProjectWorkspaceClient({
  userName,
  userEmail,
  currentUserId,
  authorizedRoles,
  project,
  policy,
  sites,
  milestones,
  members,
  assignments,
}: ProjectWorkspaceClientProps) {
  const router = useRouter();
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);

  // Site form state (create or edit)
  const [editingSiteId, setEditingSiteId] = React.useState<string | null>(null);
  const [siteName, setSiteName] = React.useState("");
  const [siteAddress, setSiteAddress] = React.useState("");
  const [siteLat, setSiteLat] = React.useState("");
  const [siteLon, setSiteLon] = React.useState("");
  const [siteRadius, setSiteRadius] = React.useState("");
  const [siteTimezone, setSiteTimezone] = React.useState("Asia/Karachi");
  const [siteSaving, setSiteSaving] = React.useState(false);

  // Milestone modal state
  const [milestoneOpen, setMilestoneOpen] = React.useState(false);
  const [mSiteId, setMSiteId] = React.useState(sites[0]?.id ?? "");
  const [mTitle, setMTitle] = React.useState("");
  const [mDescription, setMDescription] = React.useState("");
  const [mDueAt, setMDueAt] = React.useState("");
  const [mSaving, setMSaving] = React.useState(false);

  // Add Member form state
  const [memberEmail, setMemberEmail] = React.useState("");
  const [memberRole, setMemberRole] = React.useState<ProjectRole>("worker");
  const [memberSaving, setMemberSaving] = React.useState(false);
  const [removingMember, setRemovingMember] = React.useState<ProjectMemberRow | null>(null);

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

  // Weather & Penalty policy configuration state (project-editable)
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

  const resetSiteForm = () => {
    setEditingSiteId(null);
    setSiteName("");
    setSiteAddress("");
    setSiteLat("");
    setSiteLon("");
    setSiteRadius("");
    setSiteTimezone("Asia/Karachi");
  };

  const startEditSite = (site: Site) => {
    setEditingSiteId(site.id);
    setSiteName(site.name);
    setSiteAddress(site.address ?? "");
    setSiteLat(String(site.latitude));
    setSiteLon(String(site.longitude));
    setSiteRadius(String(site.radius_meters));
    setSiteTimezone(site.timezone);
    setFeedback(null);
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setFeedback({
        tone: "danger",
        message: "Browser geolocation is not available on this device.",
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSiteLat(pos.coords.latitude.toFixed(6));
        setSiteLon(pos.coords.longitude.toFixed(6));
      },
      (err) => {
        setFeedback({
          tone: "danger",
          message: `Unable to read browser location: ${err.message}`,
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  async function handleSaveSite(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const latitude = Number(siteLat);
    const longitude = Number(siteLon);
    const radiusMeters = Number(siteRadius);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters <= 0
    ) {
      setFeedback({
        tone: "danger",
        message:
          "Enter valid numeric latitude, longitude, and an explicit positive geofence radius in meters.",
      });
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
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to save site coordinates.",
        });
        return;
      }

      setFeedback({
        tone: "success",
        message: editingSiteId
          ? "Site coordinates updated and coordinate change logged."
          : "Site geofence saved.",
      });
      resetSiteForm();
      router.refresh();
    } finally {
      setSiteSaving(false);
    }
  }

  async function handleCreateMilestone(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!mSiteId) {
      setFeedback({
        tone: "danger",
        message: "Create at least one site before adding a milestone.",
      });
      return;
    }
    if (!mDueAt) {
      setFeedback({ tone: "danger", message: "Select a due date and time." });
      return;
    }

    setMSaving(true);
    try {
      const dueIso = new Date(mDueAt).toISOString();
      const res = await fetch(`/api/projects/${project.id}/milestones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: mSiteId,
          title: mTitle.trim(),
          description: mDescription.trim() || null,
          dueAt: dueIso,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to create milestone.",
        });
        return;
      }
      setMTitle("");
      setMDescription("");
      setMDueAt("");
      setMilestoneOpen(false);
      setFeedback({ tone: "success", message: "Milestone created." });
      router.refresh();
    } finally {
      setMSaving(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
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
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to add project member.",
        });
        return;
      }
      setMemberEmail("");
      setFeedback({
        tone: "success",
        message: `Added ${json.data?.profile?.full_name ?? memberEmail} as ${memberRole}.`,
      });
      router.refresh();
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleRemoveMemberConfirm() {
    if (!removingMember) return;
    setMemberSaving(true);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/members?userId=${encodeURIComponent(
          removingMember.userId
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to remove member.",
        });
        return;
      }
      setRemovingMember(null);
      setFeedback({ tone: "success", message: "Project member removed." });
      router.refresh();
    } finally {
      setMemberSaving(false);
    }
  }

  async function handleAssignWorker(milestoneId: string, workerId: string) {
    if (!workerId) return;
    setFeedback(null);
    const res = await fetch(
      `/api/projects/${project.id}/milestones/${milestoneId}/assignments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workerId }),
      }
    );
    const json = await res.json();
    if (!res.ok || !json?.ok) {
      setFeedback({
        tone: "danger",
        message: json?.message ?? "Failed to assign worker.",
      });
      return;
    }
    setFeedback({ tone: "success", message: "Worker assigned to milestone." });
    router.refresh();
  }

  async function handleRevokeWorker(milestoneId: string, workerId: string) {
    setFeedback(null);
    const res = await fetch(
      `/api/projects/${project.id}/milestones/${milestoneId}/assignments?workerId=${encodeURIComponent(
        workerId
      )}`,
      { method: "DELETE" }
    );
    const json = await res.json();
    if (!res.ok || !json?.ok) {
      setFeedback({
        tone: "danger",
        message: json?.message ?? "Failed to revoke assignment.",
      });
      return;
    }
    setFeedback({ tone: "success", message: "Worker assignment revoked." });
    router.refresh();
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
    setFeedback(null);
    setPolicySaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/policies`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Policy update blocked.",
        });
        return;
      }
      setFeedback({ tone: "success", message: "Project policy updated." });
      router.refresh();
    } finally {
      setPolicySaving(false);
    }
  }

  async function handleSaveDuplicatePolicy(e: React.FormEvent) {
    e.preventDefault();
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
          "Similar photo threshold must be left blank or be a whole number from 0 to 64.",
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
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to update duplicate detection settings.",
        });
        return;
      }
      setFeedback({
        tone: "success",
        message: "Duplicate and similar-photo policy saved.",
      });
      router.refresh();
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
        message: "Enter valid non-negative numbers for rate, cap, rainfall threshold, and grace hours.",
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
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: "danger",
          message: json?.message ?? "Failed to update weather & penalty rules.",
        });
        return;
      }
      setFeedback({
        tone: "success",
        message:
          "Weather & penalty rule configuration saved. Use the toggle above if you want to enable enforcement.",
      });
      router.refresh();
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
      headerAction={
        <Button
          size="sm"
          disabled={sites.length === 0}
          onClick={() => {
            setMSiteId(sites[0]?.id ?? "");
            setMilestoneOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Milestone
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/manager/projects"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to All Projects
          </Link>
          <div className="flex items-center gap-2">
            {project.code && (
              <span className="telemetry rounded-md bg-subtle px-2 py-0.5 text-xs text-ink-secondary">
                {project.code}
              </span>
            )}
            <Badge tone={project.status === "active" ? "verified" : "neutral"}>
              {project.status}
            </Badge>
          </div>
        </div>

        {feedback && (
          <Alert tone={feedback.tone}>{feedback.message}</Alert>
        )}

        {/* Section 1: Configured Sites & Geofence Coordinates (Stitch v2 7/5 split) */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Configured Sites &amp; Geofences
              </h2>
              <span className="text-xs text-ink-secondary">
                Allowed check-in boundary radius per site (meters)
              </span>
            </div>

            {sites.length === 0 ? (
              <EmptyState
                icon={<MapPin className="h-5 w-5" />}
                title="No sites configured"
                description="Add a site with GPS coordinates and allowed radius (meters) using the form on the right."
                className="py-8"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-border bg-canvas">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 text-xs font-semibold text-ink-secondary">
                        Site
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-xs font-semibold text-ink-secondary">
                        Coordinates (Lat, Lon)
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-xs font-semibold text-ink-secondary">
                        Radius
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-xs font-semibold text-ink-secondary">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sites.map((site) => (
                      <tr key={site.id}>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-ink">{site.name}</p>
                          <p className="text-xs text-ink-muted">{site.timezone}</p>
                        </td>
                        <td className="px-3 py-3">
                          <span className="telemetry text-xs text-ink-secondary">
                            {site.latitude.toFixed(4)}, {site.longitude.toFixed(4)}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className="telemetry text-xs font-semibold text-verified">
                            {site.radius_meters}m
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => startEditSite(site)}
                            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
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

          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-ink">
                {editingSiteId ? "Edit Site Geofence" : "Add Site Geofence"}
              </h2>
              <button
                type="button"
                onClick={handleUseBrowserGps}
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                Use GPS
              </button>
            </div>

            <form onSubmit={handleSaveSite} className="space-y-3.5">
              <Input
                label="Site Name"
                required
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. Sector B Solar Array Roof"
              />
              <Input
                label="Address / Notes (Optional)"
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                placeholder="Industrial Zone Block 4"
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
                  label="Allowed Radius (m)"
                  required
                  type="number"
                  min={1}
                  max={50000}
                  step="any"
                  telemetry
                  value={siteRadius}
                  onChange={(e) => setSiteRadius(e.target.value)}
                  placeholder="Enter meters"
                />
                <Select
                  label="Site Timezone"
                  value={siteTimezone}
                  onChange={(e) => setSiteTimezone(e.target.value)}
                  options={COMMON_TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button type="submit" loading={siteSaving} fullWidth>
                  {editingSiteId ? "Update Site Coordinates" : "Save Site Coordinates"}
                </Button>
                {editingSiteId && (
                  <Button variant="secondary" onClick={resetSiteForm}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </div>
        </section>

        {/* Section 2: Milestones & Worker Roster (Stitch v2 7/5 split) */}
        <section id="milestones" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Milestones &amp; Worker Assignments
              </h2>
              <button
                type="button"
                disabled={sites.length === 0}
                onClick={() => {
                  setMSiteId(sites[0]?.id ?? "");
                  setMilestoneOpen(true);
                }}
                className="text-xs font-semibold text-accent hover:underline disabled:opacity-45 cursor-pointer"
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
                    ? "Create a site above first, then add milestones with due dates and field instructions."
                    : "Create milestones and assign field workers from the roster."
                }
                className="py-8"
              />
            ) : (
              <div className="divide-y divide-border">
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

                  return (
                    <div key={m.id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-ink">{m.title}</p>
                          <p className="text-xs text-ink-secondary">
                            {siteNameById.get(m.site_id) ?? "Site"}
                            {m.description ? ` · ${m.description}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <MilestoneStatusPill status={m.status} />
                          <span className="telemetry text-xs text-ink-secondary">
                            Due{" "}
                            <span suppressHydrationWarning>
                              {new Date(m.due_at).toLocaleDateString("en-US", {
                                month: "short",
                                day: "2-digit",
                              })}
                            </span>
                          </span>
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
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-xs font-medium text-ink"
                            >
                              {w.fullName}
                              <button
                                type="button"
                                onClick={() => handleRevokeWorker(m.id, w.userId)}
                                aria-label={`Unassign ${w.fullName}`}
                                className="text-ink-muted hover:text-danger cursor-pointer"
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
                            className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-ink"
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

          <div id="workers" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-lg font-semibold text-ink">
                Project Roster &amp; Roles
              </h2>
              <Users className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </div>

            <form onSubmit={handleAddMember} className="space-y-3 rounded-lg border border-border bg-canvas p-3.5">
              <p className="text-xs font-semibold text-ink">
                Assign Registered Account to Project
              </p>
              <Input
                label="User Email"
                type="email"
                required
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="worker@company.com"
              />
              <Select
                label="Project Role"
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as ProjectRole)}
                options={[
                  { value: "worker", label: "Worker (Field Evidence)" },
                  { value: "client", label: "Client (Read-Only Progress)" },
                  { value: "manager", label: "Manager (Review & Setup)" },
                ]}
              />
              <Button type="submit" size="sm" loading={memberSaving} fullWidth>
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Project Member
              </Button>
            </form>

            <div className="space-y-2.5">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas/70 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {m.fullName}
                    </p>
                    <p className="truncate text-xs text-ink-muted">{m.email}</p>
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
                      {m.role}
                    </Badge>
                    {m.userId !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => setRemovingMember(m)}
                        className="text-xs font-semibold text-danger hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Section 3: Configurable Verification & Unconfirmed Business-Rule Policies */}
        {policy && (
          <section className="rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-semibold text-ink">
                  Verification &amp; Penalty Policy Controls
                </h2>
                <p className="text-xs text-ink-secondary">
                  Unconfirmed business rules remain unset and penalty
                  enforcement stays disabled until your team confirms exact
                  values.
                </p>
              </div>
              <Badge
                tone={policy.penalty_enforcement_enabled ? "verified" : "warning"}
              >
                {policy.penalty_enforcement_enabled
                  ? "Penalty Enforcement Active"
                  : "Penalty Enforcement Disabled (Unconfirmed Rules)"}
              </Badge>
            </div>

            {missingPenaltyFields.length > 0 && (
              <Alert tone="warning" title="Unconfirmed Penalty & Weather Rules">
                Missing rules required before enabling penalties:{" "}
                <span className="font-semibold">
                  {missingPenaltyFields
                    .map(formatPenaltyRuleFieldLabel)
                    .join(", ")}
                </span>
                . Server-side validation blocks enabling penalty enforcement
                while these remain unconfirmed.
              </Alert>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  {
                    field: "allow_manager_self_approval",
                    label: "Manager Self-Approval",
                    value: policy.allow_manager_self_approval,
                    note: "Recommended: Off",
                  },
                  {
                    field: "client_can_view_gps",
                    label: "Client GPS Visibility",
                    value: policy.client_can_view_gps,
                    note: "Least-privilege: Off",
                  },
                  {
                    field: "client_can_view_duplicate_flags",
                    label: "Client Duplicate Flags",
                    value: policy.client_can_view_duplicate_flags,
                    note: "Least-privilege: Off",
                  },
                  {
                    field: "client_can_view_penalties",
                    label: "Client Penalty Visibility",
                    value: policy.client_can_view_penalties,
                    note: "Least-privilege: Off",
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.field}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-canvas p-3.5"
                >
                  <div>
                    <p className="text-xs font-semibold text-ink">{item.label}</p>
                    <p className="text-[11px] text-ink-muted">{item.note}</p>
                  </div>
                  <div className="flex items-center justify-between">
                    <Badge tone={item.value ? "info" : "neutral"}>
                      {item.value ? "Enabled" : "Disabled"}
                    </Badge>
                    <button
                      type="button"
                      disabled={policySaving}
                      onClick={() =>
                        handleTogglePolicyField(item.field, !item.value)
                      }
                      className="text-xs font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {item.value ? "Disable" : "Enable"}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Configurable Duplicate & Visual Similarity Policy */}
            <form
              onSubmit={handleSaveDuplicatePolicy}
              className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas p-4 md:grid-cols-3 md:items-end"
            >
              <Select
                label="Duplicate Check Scope"
                value={dupScope}
                onChange={(e) =>
                  setDupScope(e.target.value as "project" | "global")
                }
                options={[
                  { value: "project", label: "Single Project Only (Privacy Default)" },
                  { value: "global", label: "Global Across All Projects" },
                ]}
              />
              <Input
                label="Similar Photo Threshold (0–64)"
                type="number"
                min={0}
                max={64}
                step={1}
                telemetry
                value={phashThresholdInput}
                onChange={(e) => setPhashThresholdInput(e.target.value)}
                placeholder="Unconfirmed (leave blank)"
                hint="Exact duplicate photos are always flagged; adding a threshold also flags visually similar photos."
              />
              <Button type="submit" size="md" loading={policySaving}>
                Save Duplicate Policy
              </Button>
            </form>

            {/* Configurable Weather Exemption & Daily Penalty Rule Controls */}
            <form
              onSubmit={handleSaveWeatherPenaltyRules}
              className="space-y-4 rounded-lg border border-border bg-canvas p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Open-Meteo Weather &amp; Penalty Rule Configuration
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    Specify financial currency, daily rate, cap, rainfall threshold,
                    and grace window. Enforcement stays off until explicitly enabled.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleApplyApprovedWeatherBaseline}
                  >
                    Load Recommended Defaults
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      policy.penalty_enforcement_enabled ? "secondary" : "primary"
                    }
                    loading={policySaving}
                    onClick={() =>
                      void handleTogglePolicyField(
                        "penalty_enforcement_enabled",
                        !policy.penalty_enforcement_enabled
                      )
                    }
                  >
                    {policy.penalty_enforcement_enabled
                      ? "Disable Penalty Enforcement"
                      : "Enable Penalty Enforcement"}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Input
                  label="Penalty Currency"
                  value={penaltyCurrencyInput}
                  onChange={(e) =>
                    setPenaltyCurrencyInput(e.target.value.toUpperCase())
                  }
                  placeholder="e.g. PKR or USD"
                />
                <Input
                  label="Daily Penalty Rate"
                  type="number"
                  min={0}
                  step="0.01"
                  telemetry
                  value={penaltyRateInput}
                  onChange={(e) => setPenaltyRateInput(e.target.value)}
                  placeholder="Unconfirmed (project rate)"
                />
                <Input
                  label="Maximum Penalty Cap"
                  type="number"
                  min={0}
                  step="0.01"
                  telemetry
                  value={penaltyCapInput}
                  onChange={(e) => setPenaltyCapInput(e.target.value)}
                  placeholder="Optional max cap"
                />
                <Select
                  label="Open-Meteo Rain Variable"
                  value={rainVariableInput}
                  onChange={(e) =>
                    setRainVariableInput(
                      e.target.value as "precipitation_sum" | "rain_sum" | ""
                    )
                  }
                  options={[
                    { value: "", label: "Select variable..." },
                    {
                      value: "precipitation_sum",
                      label: "precipitation_sum (All precipitation — Recommended)",
                    },
                    {
                      value: "rain_sum",
                      label: "rain_sum (Liquid rain only)",
                    },
                  ]}
                />
                <Input
                  label="Heavy-Rain Exemption Threshold (mm/day)"
                  type="number"
                  min={0}
                  step="0.1"
                  telemetry
                  value={rainThresholdInput}
                  onChange={(e) => setRainThresholdInput(e.target.value)}
                  placeholder="Recommended: 10.0"
                />
                <Select
                  label="Recent Weather Archive Lag Rule"
                  value={lagPolicyInput}
                  onChange={(e) =>
                    setLagPolicyInput(
                      e.target.value as "manual_review" | "provisional_forecast"
                    )
                  }
                  options={[
                    {
                      value: "manual_review",
                      label: "Hold Recent Days for Manual Review (Recommended)",
                    },
                    {
                      value: "provisional_forecast",
                      label: "Use Recent Forecast Until Archive Confirms",
                    },
                  ]}
                />
                <Select
                  label="Deadline Day Mode"
                  value={deadlineDayModeInput}
                  onChange={(e) =>
                    setDeadlineDayModeInput(
                      e.target.value as "calendar_days" | "working_days" | ""
                    )
                  }
                  options={[
                    { value: "", label: "Select mode..." },
                    {
                      value: "calendar_days",
                      label: "Calendar Days (Recommended)",
                    },
                    { value: "working_days", label: "Working Days" },
                  ]}
                />
                <Select
                  label="Resubmission Clock Rule"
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
                    { value: "", label: "Select clock rule..." },
                    {
                      value: "final_approved_submission",
                      label: "Final Approved (Excludes Manager Wait — Recommended)",
                    },
                    {
                      value: "first_submission",
                      label: "First Submission",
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Link
                  href="/manager/penalties"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Open Weather Exemptions &amp; Penalty Evaluations &rarr;
                </Link>
                <Button type="submit" size="md" loading={policySaving}>
                  Save Weather &amp; Penalty Rules
                </Button>
              </div>
            </form>
          </section>
        )}
      </div>

      {/* Create Milestone Modal */}
      <Modal
        open={milestoneOpen}
        onClose={() => setMilestoneOpen(false)}
        title="Create Milestone"
        description="Bind a deliverable milestone and field instructions to a configured site."
        footer={
          <>
            <Button variant="secondary" onClick={() => setMilestoneOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-milestone-form" loading={mSaving}>
              Save Milestone
            </Button>
          </>
        }
      >
        <form id="create-milestone-form" onSubmit={handleCreateMilestone} className="space-y-4">
          <Select
            label="Site"
            required
            value={mSiteId}
            onChange={(e) => setMSiteId(e.target.value)}
            options={sites.map((s) => ({
              value: s.id,
              label: `${s.name} (${s.radius_meters}m radius)`,
            }))}
          />
          <Input
            label="Milestone Title"
            required
            value={mTitle}
            onChange={(e) => setMTitle(e.target.value)}
            placeholder="e.g. Inverter Array Mounting & Grounding"
          />
          <Input
            label="Due Date & Time"
            required
            type="datetime-local"
            value={mDueAt}
            onChange={(e) => setMDueAt(e.target.value)}
          />
          <Textarea
            label="Field Evidence Instructions (Optional)"
            value={mDescription}
            onChange={(e) => setMDescription(e.target.value)}
            placeholder="Describe what must be clearly visible in the worker's live camera capture."
          />
        </form>
      </Modal>

      {/* Confirm Member Removal Modal */}
      <Modal
        open={Boolean(removingMember)}
        onClose={() => setRemovingMember(null)}
        title="Remove Project Member?"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemovingMember(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={memberSaving}
              onClick={handleRemoveMemberConfirm}
            >
              Confirm Remove
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-3 text-sm text-ink-secondary">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
          <p>
            Remove <span className="font-semibold text-ink">{removingMember?.fullName}</span>{" "}
            from this project? Existing historical submissions remain preserved.
          </p>
        </div>
      </Modal>
    </ManagerShell>
  );
}
