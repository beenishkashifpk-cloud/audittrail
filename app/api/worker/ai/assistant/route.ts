import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { workerAssistantRequestSchema } from "@/lib/domain/worker-ai";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { askWorkerTaskAssistant } from "@/lib/server/worker-ai";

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
    return apiError("VALIDATION_ERROR", "Please enter a question.", 400);
  }

  try {
    rawBody = JSON.parse(text);
  } catch {
    return apiError("INVALID_JSON", "Invalid assistant request.", 400);
  }

  const parsed = workerAssistantRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await askWorkerTaskAssistant({
    actorId: ctx.userId,
    question: parsed.data.question,
    milestoneId: parsed.data.milestoneId ?? null,
    history: parsed.data.history ?? [],
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200);
}
