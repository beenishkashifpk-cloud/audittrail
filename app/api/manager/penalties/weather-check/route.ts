import { z } from "zod";
import { apiError, apiSuccess, apiValidationError } from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { checkMilestoneSiteWeather } from "@/lib/server/penalties";

const weatherCheckSchema = z.object({
  projectId: z.string().uuid("Invalid project ID."),
  milestoneId: z.string().uuid("Invalid milestone ID."),
  assessmentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format.")
    .optional(),
});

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

  const parsed = weatherCheckSchema.safeParse(body);
  if (!parsed.success) {
    return apiValidationError(parsed.error);
  }

  const result = await checkMilestoneSiteWeather({
    actorId: ctx.userId,
    projectId: parsed.data.projectId,
    milestoneId: parsed.data.milestoneId,
    assessmentDate: parsed.data.assessmentDate,
  });

  if (!result.ok) {
    return apiError(result.code, result.message, result.status);
  }

  return apiSuccess(result.data);
}
