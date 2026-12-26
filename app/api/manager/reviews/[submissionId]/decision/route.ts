import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { submissionDecisionSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { dispatchReviewDecisionNotifications } from "@/lib/server/notifications";
import { submitManagerReviewDecision } from "@/lib/server/reviews";

export async function POST(
  request: Request,
  context: { params: Promise<{ submissionId: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = submissionDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const { submissionId } = await context.params;
  const outcome = await submitManagerReviewDecision({
    actorId: ctx.userId,
    submissionId,
    decision: parsed.data.decision,
    reason: parsed.data.reason,
    idempotencyKey: parsed.data.idempotencyKey,
    expectedMilestoneId: parsed.data.milestoneId,
  });

  if (!outcome.ok) {
    return apiError(
      outcome.code,
      outcome.message,
      outcome.status,
      outcome.details
    );
  }

  if (!outcome.replayed) {
    await dispatchReviewDecisionNotifications({
      submissionId,
      milestoneId: outcome.data.milestone_id,
      decision: parsed.data.decision,
      reason: parsed.data.reason,
    });
  }

  return apiSuccess(outcome.data, outcome.status, {
    replayed: outcome.replayed,
  });
}
