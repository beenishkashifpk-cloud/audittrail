import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { assistantRequestBodySchema } from "@/lib/domain/ai-intelligence";
import { askManagerAssistant } from "@/lib/server/ai-intelligence";
import { getAuthenticatedContext } from "@/lib/server/auth";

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
    return apiError("VALIDATION_ERROR", "Please enter a question to ask the assistant.", 400);
  }
  try {
    rawBody = JSON.parse(text);
  } catch {
    return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  const parsed = assistantRequestBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await askManagerAssistant({
    actorId: ctx.userId,
    question: parsed.data.question,
    projectId: parsed.data.projectId ?? null,
    history: parsed.data.history ?? [],
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200);
}
