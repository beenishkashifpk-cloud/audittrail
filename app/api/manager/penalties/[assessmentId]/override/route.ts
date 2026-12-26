import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { overridePenaltySchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { overrideManagerPenaltyAssessment } from "@/lib/server/penalties";

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> }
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

  const parsed = overridePenaltySchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const { assessmentId } = await context.params;
  const result = await overrideManagerPenaltyAssessment({
    actorId: ctx.userId,
    assessmentId,
    overrideAmount: parsed.data.overrideAmount,
    overrideReason: parsed.data.overrideReason,
    idempotencyKey: parsed.data.idempotencyKey,
  });

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data, result.status, { replayed: result.replayed });
}
