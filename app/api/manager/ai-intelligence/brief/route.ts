import { z } from "zod";
import {
  apiError,
  apiSuccess,
  apiValidationError,
  isSameOriginRequest,
} from "@/lib/api/response";
import { briefRequestBodySchema } from "@/lib/domain/ai-intelligence";
import {
  generateProjectIntelligenceBrief,
  getProjectIntelligenceBrief,
} from "@/lib/server/ai-intelligence";
import { getAuthenticatedContext } from "@/lib/server/auth";

export const maxDuration = 60;

const optionalUuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId")?.trim() || null;
  if (projectId && !optionalUuidSchema.safeParse(projectId).success) {
    return apiError("INVALID_PROJECT_ID", "The selected project link is not valid.", 400);
  }

  const outcome = await getProjectIntelligenceBrief({
    userId: ctx.userId,
    projectId,
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data);
}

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
      return apiError("INVALID_JSON", "Request body must be valid JSON.", 400);
    }
  }

  const parsed = briefRequestBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const outcome = await generateProjectIntelligenceBrief({
    actorId: ctx.userId,
    projectId: parsed.data.projectId ?? null,
    forceRegenerate: Boolean(parsed.data.forceRegenerate),
  });

  if (!outcome.ok) {
    return apiError(
      outcome.code,
      outcome.message,
      outcome.status,
      outcome.snapshot ? { snapshot: outcome.snapshot } : undefined
    );
  }

  return apiSuccess(outcome.data, outcome.status, {
    replayed: outcome.data.cached,
  });
}
