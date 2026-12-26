import { z } from "zod";
import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { evaluatePenaltiesSchema } from "@/lib/domain/schemas";
import { getAuthenticatedContext } from "@/lib/server/auth";
import {
  evaluateProjectPenalties,
  getManagerPenaltiesOverview,
} from "@/lib/server/penalties";

const uuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId") || undefined;
  if (projectId && !uuidSchema.safeParse(projectId).success) {
    return apiError("INVALID_ID", "Invalid project ID.", 400);
  }

  const res = await getManagerPenaltiesOverview(ctx.userId, projectId, {
    allowAdminEmpty: ctx.profile?.account_role === "admin",
  });
  if (!res.ok) {
    return apiError(res.code, res.message, res.status);
  }

  return apiSuccess(res.data);
}

export async function POST(request: Request) {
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

  const parsed = evaluatePenaltiesSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await evaluateProjectPenalties({
    actorId: ctx.userId,
    projectId: parsed.data.projectId,
    milestoneId: parsed.data.milestoneId,
    preserveOverride: parsed.data.preserveOverride,
  });

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess({
    evaluatedCount: result.evaluatedCount,
    results: result.results,
  });
}
