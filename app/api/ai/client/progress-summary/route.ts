import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { clientProgressSummaryRequestSchema } from "@/lib/domain/client-ai";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { runClientProjectProgressSummary } from "@/lib/server/client-ai";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError("FORBIDDEN", "Cross-origin request blocked.", 403);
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
      return apiError("INVALID_JSON", "Invalid progress summary request.", 400);
    }
  }

  const parsed = clientProgressSummaryRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await runClientProjectProgressSummary({
    actorId: ctx.userId,
    projectId: parsed.data.projectId ?? null,
    forceRegenerate: parsed.data.forceRegenerate ?? false,
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200, { replayed: outcome.data.cached });
}
