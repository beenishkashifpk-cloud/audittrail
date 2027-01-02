import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { clientAssistantRequestSchema } from "@/lib/domain/client-ai";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { askClientProjectAssistant } from "@/lib/server/client-ai";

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

  const parsed = clientAssistantRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await askClientProjectAssistant({
    actorId: ctx.userId,
    question: parsed.data.question,
    projectId: parsed.data.projectId ?? null,
    milestoneId: parsed.data.milestoneId ?? null,
    history: parsed.data.history ?? [],
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200);
}
