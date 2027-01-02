import {
  apiError,
  apiSuccess,
  isSameOriginRequest,
} from "@/lib/api/response";
import { getAuthenticatedContext } from "@/lib/server/auth";
import { runWorkerPreSubmitPhotoCheck } from "@/lib/server/worker-ai";

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return apiError("FORBIDDEN", "Cross-origin request blocked.", 403);
  }

  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError("INVALID_FORM_DATA", "Expected a photo upload.", 400);
  }

  const milestoneId = formData.get("milestoneId");
  const fileEntry = formData.get("file");

  if (typeof milestoneId !== "string" || !milestoneId.trim()) {
    return apiError("INVALID_MILESTONE_ID", "Select a task before checking a photo.", 400);
  }

  if (!(fileEntry instanceof File)) {
    return apiError("FILE_REQUIRED", "Take or select a photo first.", 400);
  }

  const bytes = new Uint8Array(await fileEntry.arrayBuffer());
  const outcome = await runWorkerPreSubmitPhotoCheck({
    actorId: ctx.userId,
    milestoneId: milestoneId.trim(),
    fileSizeBytes: fileEntry.size,
    bytes,
  });

  if (!outcome.ok) {
    return apiError(outcome.code, outcome.message, outcome.status);
  }

  return apiSuccess(outcome.data, 200, { replayed: outcome.data.cached });
}
