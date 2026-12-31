import { z } from "zod";
import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { triggerAiAnalysisSchema } from "@/lib/domain/ai-evidence";
import {
  getSubmissionAiEvidenceSummary,
  triggerSubmissionAiAnalysis,
} from "@/lib/server/ai-evidence";
import { getAuthenticatedContext, verifyProjectRole } from "@/lib/server/auth";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const uuidSchema = z.string().uuid();

function isSameOriginIfPresent(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { submissionId } = await context.params;
  if (!uuidSchema.safeParse(submissionId).success) {
    return apiError("INVALID_SUBMISSION_ID", "Invalid submission identifier.", 400);
  }

  const admin = createAdminSupabaseClient();
  const { data: subRow } = await admin
    .from("submissions")
    .select("id, project_id")
    .eq("id", submissionId)
    .maybeSingle();

  if (!subRow) {
    return apiError("SUBMISSION_NOT_FOUND", "Evidence submission not found.", 404);
  }

  const role = await verifyProjectRole(subRow.project_id as string, ctx.userId, [
    "manager",
  ]);
  if (!role) {
    return apiError(
      "FORBIDDEN",
      "Only authorized project managers can view AI evidence analysis.",
      403
    );
  }

  const summary = await getSubmissionAiEvidenceSummary({ submissionId });
  return apiSuccess(summary);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  if (!isSameOriginIfPresent(request)) {
    return apiError("FORBIDDEN", "Cross-origin AI inspection request blocked.", 403);
  }

  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  let rawBody: unknown = {};
  const text = await request.text().catch(() => "");
  if (text.trim()) {
    try {
      rawBody = JSON.parse(text);
    } catch {
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }
  }

  const parsed = triggerAiAnalysisSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const { submissionId } = await context.params;
  const outcome = await triggerSubmissionAiAnalysis({
    actorId: ctx.userId,
    submissionId,
    forceRerun: Boolean(parsed.data.forceRerun),
  });

  if (!outcome.ok) {
    return apiError(
      outcome.code,
      outcome.message,
      outcome.status,
      outcome.summary ? { aiEvidence: outcome.summary } : undefined
    );
  }

  return apiSuccess(
    {
      record: outcome.record,
      aiEvidence: outcome.summary,
    },
    outcome.status,
    { replayed: outcome.cached }
  );
}
