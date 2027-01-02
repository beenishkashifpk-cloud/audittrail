import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { clientMilestoneUpdateRequestSchema } from "@/lib/domain/client-ai";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { runClientMilestoneUpdate } from "@/lib/server/client-ai";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError("FORBIDDEN", "Cross-origin request blocked.", 403);
  }

  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  let rawBody: unknown = null;
  const text = await request.text().catch(() => "");
  if (!text.trim()) {
    return apiError("VALIDATION_ERROR", "Select a milestone first.", 400);
  }

  try {
    rawBody = JSON.parse(text);
  } catch {
    return apiError("INVALID_JSON", "Invalid milestone update request.", 400);
  }

  const parsed = clientMilestoneUpdateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await runClientMilestoneUpdate({
    actorId: ctx.userId,
    milestoneId: parsed.data.milestoneId,
    forceRegenerate: parsed.data.forceRegenerate ?? false,
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200, { replayed: outcome.data.cached });
}
