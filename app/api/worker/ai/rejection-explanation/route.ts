import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { workerRejectionExplanationRequestSchema } from "@/lib/domain/worker-ai";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { runWorkerRejectionExplanation } from "@/lib/server/worker-ai";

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
  try {
    rawBody = JSON.parse(text);
  } catch {
    return apiError("INVALID_JSON", "Invalid submission check request.", 400);
  }

  const parsed = workerRejectionExplanationRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await runWorkerRejectionExplanation({
    actorId: ctx.userId,
    submissionId: parsed.data.submissionId,
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200);
}
