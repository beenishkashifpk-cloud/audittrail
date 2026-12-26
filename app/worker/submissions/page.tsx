import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { History } from "lucide-react";
import { WorkerShell } from "@/components/layout";
import {
  CardSkeleton,
  DuplicateStatusPill,
  EmptyState,
  LocationStatusPill,
  SubmissionReviewStatusPill,
  SystemVerificationPill,
  UnauthorizedState,
} from "@/components/ui";
import { deriveSystemVerificationStatus } from "@/lib/domain/state-machine";
import type {
  DuplicateStatus,
  LocationStatus,
  SubmissionReviewStatus,
} from "@/lib/domain/types";
import {
  getUserProjectMemberships,
  requireAuthenticatedPage,
} from "@/lib/server/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Submission History — Worker",
};

async function WorkerSubmissionsLoader() {
  const ctx = await requireAuthenticatedPage();
  const memberships = await getUserProjectMemberships(ctx.userId);
  const rolesSet = new Set(memberships.map((m) => m.role));

  if (!rolesSet.has("worker")) {
    const returnHref =
      rolesSet.has("manager") || ctx.profile?.account_role === "admin"
        ? "/manager"
        : rolesSet.has("client")
        ? "/client"
        : "/welcome";
    return (
      <UnauthorizedState
        title="Field Worker Access Required"
        description={
          memberships.length === 0
            ? "Your account has not been assigned a project role yet. Ask a Project Manager or workspace administrator to grant access."
            : "Only assigned Field Workers can view their field submission history."
        }
        returnHref={returnHref}
        returnLabel={
          memberships.length === 0
            ? "Go to Account Status"
            : "Return to Your Workspace"
        }
      />
    );
  }

  const supabase = await createServerSupabaseClient();
  const [subsRes, assignedRes] = await Promise.all([
    supabase
      .from("submissions")
      .select(
        "id, milestone_id, attempt_number, received_at, captured_at, distance_from_site_meters, gps_accuracy_meters, location_status, duplicate_status, review_status, sha256"
      )
      .eq("worker_id", ctx.userId)
      .order("received_at", { ascending: false })
      .limit(50),
    supabase.rpc("get_worker_assigned_milestones"),
  ]);

  const titleByMilestone = new Map<string, { title: string; site: string; radius: number }>();
  for (const m of (assignedRes.data as Array<{
    milestone_id: string;
    title: string;
    site_name: string;
    site_radius_meters: number;
  }> | null) ?? []) {
    titleByMilestone.set(m.milestone_id, {
      title: m.title,
      site: m.site_name,
      radius: Number(m.site_radius_meters),
    });
  }

  const rows = subsRes.data ?? [];
  const authorizedRoles = Array.from(rolesSet).map(
    (r) => r[0].toUpperCase() + r.slice(1)
  );

  return (
    <WorkerShell
      pageTitle="Submission History"
      backHref="/worker"
      userName={ctx.profile?.full_name ?? ctx.email.split("@")[0]}
      userEmail={ctx.email}
      authorizedRoles={authorizedRoles}
    >
      <div className="mx-auto max-w-2xl space-y-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="No submissions recorded yet"
            description="Once you submit live-captured site evidence, server verification receipts and manager decisions appear here."
            action={
              <Link
                href="/worker/capture"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white"
              >
                Capture Evidence
              </Link>
            }
          />
        ) : (
          rows.map((s) => {
            const meta = titleByMilestone.get(s.milestone_id);
            const verStatus = deriveSystemVerificationStatus({
              locationStatus: s.location_status as LocationStatus,
              duplicateStatus: s.duplicate_status as DuplicateStatus,
            });
            const revStatus: SubmissionReviewStatus =
              (s.review_status as SubmissionReviewStatus | null) ??
              "pending_review";

            return (
              <article
                key={s.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-ink">
                      {meta?.title ?? "Milestone Submission"}
                    </h2>
                    <p className="text-xs text-ink-secondary">
                      {meta?.site ?? "Site"} · Attempt #{s.attempt_number}
                    </p>
                  </div>
                  <span className="telemetry text-xs text-ink-muted">
                    {new Date(s.received_at).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SystemVerificationPill status={verStatus} />
                  <LocationStatusPill status={s.location_status as LocationStatus} />
                  <DuplicateStatusPill status={s.duplicate_status as DuplicateStatus} />
                  <SubmissionReviewStatusPill status={revStatus} />
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-xs">
                  <div>
                    <span className="text-ink-muted">Site Distance: </span>
                    <span className="telemetry font-semibold text-ink">
                      {s.distance_from_site_meters !== null
                        ? `${s.distance_from_site_meters}m${meta ? ` / ${meta.radius}m` : ""}`
                        : "Unavailable"}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-ink-muted">Confirmation ID: </span>
                    <span className="telemetry text-ink">
                      #{String(s.id).slice(0, 8).toUpperCase()}
                    </span>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </WorkerShell>
  );
}

export default function WorkerSubmissionsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl space-y-4 p-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      }
    >
      <WorkerSubmissionsLoader />
    </Suspense>
  );
}
