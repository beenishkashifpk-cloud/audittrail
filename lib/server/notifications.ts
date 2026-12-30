import "server-only";

import { z } from "zod";
import { sanitizeDatabaseError } from "@/lib/api/response";
import { getServerEnv } from "@/lib/env";
import type { NotificationDeliveryStatus } from "@/lib/domain/types";
import { verifyProjectRole } from "@/lib/server/auth";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const MAX_NOTIFICATION_RETRY_ATTEMPTS = 5;

const uuidSchema = z.string().uuid();

export interface DispatchEmailInput {
  projectId: string;
  milestoneId?: string | null;
  eventType:
    | "evidence_submitted"
    | "evidence_approved"
    | "evidence_rejected"
    | "penalty_applied"
    | "weather_exemption_granted";
  recipientUserId: string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  summaryText: string;
  actionPath: string;
  dedupeKey?: string;
  metadata?: Record<string, unknown>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function isRealResendKeyConfigured(apiKey: string | undefined): boolean {
  if (!apiKey) return false;
  const trimmed = apiKey.trim();
  if (!trimmed || trimmed.startsWith("re_placeholder")) return false;
  return true;
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<
  | { ok: true; messageId: string }
  | { ok: false; errorMessage: string }
> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
      signal: AbortSignal.timeout(6000),
    });

    const json = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!res.ok) {
      const msg =
        typeof json.message === "string"
          ? json.message
          : `Resend HTTP ${res.status}`;
      return { ok: false, errorMessage: msg };
    }

    return {
      ok: true,
      messageId: typeof json.id === "string" ? json.id : "sent",
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage:
        err instanceof Error ? err.message : "Network error sending email",
    };
  }
}

/**
 * Records an in-app notification row and attempts best-effort Resend email delivery.
 * Strict invariants:
 * - Never exposes private Storage URLs, raw GPS coordinates, or secrets in email or payload.
 * - Never throws back into primary DB commit flows (approvals, rejections, submissions).
 */
export async function queueAndAttemptNotification(
  input: DispatchEmailInput
): Promise<{
  recorded: boolean;
  deliveryStatus: NotificationDeliveryStatus;
  notificationId?: string;
}> {
  try {
    const admin = createAdminSupabaseClient();
    const env = getServerEnv();
    const targetEmail = env.EMAIL_DEMO_OVERRIDE_TO || input.recipientEmail;
    const effectiveSubject = env.EMAIL_DEMO_OVERRIDE_TO
      ? `[Demo -> ${input.recipientEmail}] ${input.subject}`
      : input.subject;

    const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
    const safeLink = `${appUrl}${input.actionPath.startsWith("/") ? input.actionPath : "/"}`;

    const safePayload = {
      recipientName: input.recipientName,
      summaryText: input.summaryText,
      actionPath: input.actionPath,
      ...(input.metadata ?? {}),
    };

    const { data: inserted, error: insertErr } = await admin
      .from("notifications")
      .insert({
        project_id: input.projectId,
        milestone_id: input.milestoneId ?? null,
        event_type: input.eventType,
        recipient_user_id: input.recipientUserId,
        recipient_email: targetEmail,
        subject: effectiveSubject,
        payload: safePayload,
        delivery_status: "pending",
        attempt_count: 0,
        ...(input.dedupeKey ? { dedupe_key: input.dedupeKey } : {}),
      })
      .select("id")
      .single();

    if (insertErr || !inserted?.id) {
      // Dedupe conflict (23505) cleanly prevents duplicate notifications without failing caller
      return { recorded: false, deliveryStatus: "pending" };
    }

    const notificationId = inserted.id as string;

    if (!isRealResendKeyConfigured(env.RESEND_API_KEY)) {
      await admin
        .from("notifications")
        .update({
          delivery_status: "skipped_demo",
          last_error:
            "Email updates are not set up yet. Your team can still see updates in AuditTrail.",
          last_attempt_at: new Date().toISOString(),
        })
        .eq("id", notificationId);

      return {
        recorded: true,
        deliveryStatus: "skipped_demo",
        notificationId,
      };
    }

    const textBody = `${input.summaryText}\n\nOpen in AuditTrail: ${safeLink}\n\n(Note: Evidence photos remain private inside AuditTrail.)`;
    const htmlBody = `
      <div style="font-family: sans-serif; color: #0F172A; line-height: 1.5; max-width: 560px;">
        <p style="font-size: 12px; color: #1E40AF; font-weight: 700; margin-bottom: 8px;">AUDITTRAIL FIELD VERIFICATION</p>
        <h2 style="font-size: 18px; margin: 0 0 12px;">${escapeHtml(input.subject)}</h2>
        <p style="font-size: 14px; color: #334155;">${escapeHtml(input.summaryText)}</p>
        <p style="margin: 20px 0;">
          <a href="${escapeHtml(safeLink)}" style="background:#1E40AF;color:#ffffff;padding:10px 16px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">
            View in AuditTrail
          </a>
        </p>
        <p style="font-size: 11px; color: #64748B;">For security, field photographs and GPS telemetry are only visible after signing in to AuditTrail.</p>
      </div>
    `;

    const sendRes = await sendViaResend({
      apiKey: env.RESEND_API_KEY!,
      from: env.EMAIL_FROM,
      to: targetEmail,
      subject: effectiveSubject,
      text: textBody,
      html: htmlBody,
    });

    const nextStatus: NotificationDeliveryStatus = sendRes.ok ? "sent" : "failed";
    await admin
      .from("notifications")
      .update({
        delivery_status: nextStatus,
        attempt_count: 1,
        provider_message_id: sendRes.ok ? sendRes.messageId : null,
        last_error: sendRes.ok ? null : sendRes.errorMessage,
        last_attempt_at: new Date().toISOString(),
      })
      .eq("id", notificationId);

    return {
      recorded: true,
      deliveryStatus: nextStatus,
      notificationId,
    };
  } catch (err) {
    console.warn(
      "[notifications] post-commit dispatch skipped safely:",
      err instanceof Error ? err.message : err
    );
    return { recorded: false, deliveryStatus: "failed" };
  }
}

/**
 * Post-commit helper when a worker submits evidence (notifies project managers in-app/email).
 */
export async function dispatchSubmissionNotifications(params: {
  projectId: string;
  milestoneId: string;
  submissionId: string;
  workerUserId: string;
}): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    const [projRes, mileRes, workerRes, mgrMembersRes] = await Promise.all([
      admin.from("projects").select("name").eq("id", params.projectId).maybeSingle(),
      admin
        .from("milestones")
        .select("title")
        .eq("id", params.milestoneId)
        .maybeSingle(),
      admin
        .from("profiles")
        .select("full_name")
        .eq("id", params.workerUserId)
        .maybeSingle(),
      admin
        .from("project_members")
        .select("user_id")
        .eq("project_id", params.projectId)
        .eq("role", "manager"),
    ]);

    const mgrIds = (mgrMembersRes.data ?? [])
      .map((m) => m.user_id as string)
      .filter((id) => id !== params.workerUserId);
    if (mgrIds.length === 0) return;

    const { data: mgrProfiles } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .in("id", mgrIds);

    const projectName = (projRes.data?.name as string) ?? "Project";
    const milestoneTitle = (mileRes.data?.title as string) ?? "Milestone";
    const workerName = (workerRes.data?.full_name as string) ?? "Field Worker";

    await Promise.all(
      (mgrProfiles ?? []).map((mgr) =>
        queueAndAttemptNotification({
          projectId: params.projectId,
          milestoneId: params.milestoneId,
          eventType: "evidence_submitted",
          recipientUserId: mgr.id as string,
          recipientEmail: mgr.email as string,
          recipientName: (mgr.full_name as string) ?? "Project Manager",
          subject: `New Evidence Submitted: ${milestoneTitle} (${projectName})`,
          summaryText: `${workerName} submitted milestone evidence for "${milestoneTitle}" on ${projectName}. Open the Manager Review Inspector to verify GPS, pHash, and photo quality.`,
          actionPath: `/manager/reviews/${params.submissionId}`,
          dedupeKey: `evidence_submitted:${params.submissionId}:${mgr.id}`,
          metadata: { projectName, milestoneTitle, submissionId: params.submissionId },
        })
      )
    );
  } catch (err) {
    console.warn("[notifications] submission dispatch error:", err);
  }
}

/**
 * Post-commit helper when a Manager approves or rejects a worker's submission.
 */
export async function dispatchReviewDecisionNotifications(params: {
  submissionId: string;
  milestoneId: string;
  decision: "approved" | "rejected";
  reason: string;
}): Promise<void> {
  try {
    const admin = createAdminSupabaseClient();
    const { data: sub } = await admin
      .from("submissions")
      .select("id, project_id, worker_id, attempt_number")
      .eq("id", params.submissionId)
      .maybeSingle();

    if (!sub) return;

    const [projRes, mileRes, workerRes] = await Promise.all([
      admin.from("projects").select("name").eq("id", sub.project_id).maybeSingle(),
      admin
        .from("milestones")
        .select("title")
        .eq("id", params.milestoneId)
        .maybeSingle(),
      admin
        .from("profiles")
        .select("id, full_name, email")
        .eq("id", sub.worker_id)
        .maybeSingle(),
    ]);

    if (!workerRes.data?.email) return;

    const projectName = (projRes.data?.name as string) ?? "Project";
    const milestoneTitle = (mileRes.data?.title as string) ?? "Milestone";
    const isRejected = params.decision === "rejected";

    await queueAndAttemptNotification({
      projectId: sub.project_id as string,
      milestoneId: params.milestoneId,
      eventType: isRejected ? "evidence_rejected" : "evidence_approved",
      recipientUserId: workerRes.data.id as string,
      recipientEmail: workerRes.data.email as string,
      recipientName: (workerRes.data.full_name as string) ?? "Field Worker",
      subject: isRejected
        ? `Resubmission Required: ${milestoneTitle} (${projectName})`
        : `Milestone Approved: ${milestoneTitle} (${projectName})`,
      summaryText: isRejected
        ? `Your attempt #${sub.attempt_number} for "${milestoneTitle}" (${projectName}) was rejected by the project manager. Reason: ${params.reason}`
        : `Your evidence for "${milestoneTitle}" (${projectName}) has been approved by the project manager.`,
      actionPath: isRejected
        ? `/worker/capture?milestoneId=${params.milestoneId}`
        : "/worker/submissions",
      dedupeKey: `${params.decision}:${params.submissionId}`,
      metadata: {
        projectName,
        milestoneTitle,
        decision: params.decision,
        attemptNumber: sub.attempt_number,
      },
    });
  } catch (err) {
    console.warn("[notifications] decision dispatch error:", err);
  }
}

/**
 * Retries sending an email notification from the Manager Notification Delivery log.
 * Verifies project-manager authorization before attempting delivery.
 */
export async function retryNotificationDelivery(params: {
  actorId: string;
  notificationId: string;
}): Promise<
  | { ok: true; deliveryStatus: NotificationDeliveryStatus; error?: string | null }
  | { ok: false; status: number; code: string; message: string }
> {
  if (!uuidSchema.safeParse(params.notificationId).success) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NOTIFICATION_ID",
      message: "Invalid notification identifier.",
    };
  }

  const admin = createAdminSupabaseClient();
  const env = getServerEnv();

  const { data: notif, error: fetchErr } = await admin
    .from("notifications")
    .select("*")
    .eq("id", params.notificationId)
    .maybeSingle();

  if (fetchErr || !notif) {
    return {
      ok: false,
      status: 404,
      code: "NOTIFICATION_NOT_FOUND",
      message: "Notification record not found.",
    };
  }

  const role = await verifyProjectRole(
    notif.project_id as string,
    params.actorId,
    ["manager"]
  );
  if (!role) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Only authorized project managers can retry project notification deliveries.",
    };
  }

  if (Number(notif.attempt_count ?? 0) >= MAX_NOTIFICATION_RETRY_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      code: "RETRY_LIMIT_REACHED",
      message: `This notification has reached the maximum retry limit (${MAX_NOTIFICATION_RETRY_ATTEMPTS} attempts).`,
    };
  }

  const [actorRate, notifRate] = await Promise.all([
    checkRateLimit({
      actorKey: params.actorId,
      endpoint: "POST:/api/manager/notifications/retry",
      limit: 10,
      windowSeconds: 600,
      failClosed: true,
    }),
    checkRateLimit({
      actorKey: `notif:${params.notificationId}`,
      endpoint: "POST:/api/manager/notifications/retry:resource",
      limit: 3,
      windowSeconds: 600,
      failClosed: true,
    }),
  ]);
  if (!actorRate.allowed || !notifRate.allowed) {
    const unavailable = Boolean(actorRate.unavailable || notifRate.unavailable);
    return {
      ok: false,
      status: unavailable ? 503 : 429,
      code: unavailable ? "RATE_LIMIT_UNAVAILABLE" : "RATE_LIMITED",
      message: unavailable
        ? "Retry check is temporarily unavailable. Please try again in a moment."
        : "Too many retry attempts. Wait a few minutes before retrying.",
    };
  }

  if (!isRealResendKeyConfigured(env.RESEND_API_KEY)) {
    return {
      ok: false,
      status: 400,
      code: "EMAIL_NOT_CONFIGURED",
      message:
        "Email updates are not set up yet. Your team can still see updates in AuditTrail.",
    };
  }

  const payload = (notif.payload ?? {}) as Record<string, unknown>;
  const summaryText =
    typeof payload.summaryText === "string"
      ? payload.summaryText
      : String(notif.subject);
  const actionPath =
    typeof payload.actionPath === "string" ? payload.actionPath : "/";
  const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const safeLink = `${appUrl}${actionPath.startsWith("/") ? actionPath : "/"}`;

  const sendRes = await sendViaResend({
    apiKey: env.RESEND_API_KEY!,
    from: env.EMAIL_FROM,
    to: notif.recipient_email as string,
    subject: notif.subject as string,
    text: `${summaryText}\n\nOpen in AuditTrail: ${safeLink}`,
    html: `<p>${escapeHtml(summaryText)}</p><p><a href="${escapeHtml(safeLink)}">Open in AuditTrail</a></p>`,
  });

  const nextStatus: NotificationDeliveryStatus = sendRes.ok ? "sent" : "failed";
  await admin
    .from("notifications")
    .update({
      delivery_status: nextStatus,
      attempt_count: Number(notif.attempt_count ?? 0) + 1,
      provider_message_id: sendRes.ok ? sendRes.messageId : null,
      last_error: sendRes.ok ? null : sendRes.errorMessage,
      last_attempt_at: new Date().toISOString(),
    })
    .eq("id", params.notificationId);

  return {
    ok: true,
    deliveryStatus: nextStatus,
    error: sendRes.ok ? null : sendRes.errorMessage,
  };
}

export async function getUserInAppNotifications(userId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("notifications")
    .select(
      "id, project_id, milestone_id, event_type, subject, payload, delivery_status, read_at, created_at"
    )
    .eq("recipient_user_id", userId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (error) {
    console.error("[notifications:LOAD_FAILED]", error);
    const { safeMessage } = sanitizeDatabaseError(
      error,
      "Unable to load notifications right now."
    );
    return { ok: false as const, error: safeMessage };
  }

  const items = data ?? [];
  return {
    ok: true as const,
    items,
    unreadCount: items.filter((n) => !n.read_at).length,
  };
}
