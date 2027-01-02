import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import type { ApiError, ApiSuccess } from "@/lib/domain/types";

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function apiSuccess<T>(
  data: T,
  status = 200,
  extra?: { replayed?: boolean }
): NextResponse<ApiSuccess<T>> {
  const payload: ApiSuccess<T> = {
    ok: true,
    data,
    ...(extra?.replayed !== undefined ? { replayed: extra.replayed } : {}),
  };
  return NextResponse.json(payload, { status });
}

export function apiError(
  code: string,
  message: string,
  status = 400,
  details?: Record<string, unknown>
): NextResponse<ApiError> {
  const payload: ApiError = {
    ok: false,
    code,
    message,
    ...(details ? { details } : {}),
  };
  return NextResponse.json(payload, { status });
}

export function apiValidationError(
  error: ZodError
): NextResponse<ApiError> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_root";
    fieldErrors[key] = [...(fieldErrors[key] ?? []), issue.message];
  }
  return apiError(
    "VALIDATION_ERROR",
    "One or more input fields are invalid.",
    400,
    { fields: fieldErrors }
  );
}

const INTERNAL_DB_PATTERN =
  /schema cache|PGRST|function\s+public\.|relation\s+"|row-level security|violates\s+|sqlstate|duplicate key value|syntax error|permission denied for/i;

const MISSING_DB_OBJECT_PATTERN =
  /could not find the function|in the schema cache|relation\s+"[^"]+"\s+does not exist|does not exist/i;

/**
 * Strips internal PostgreSQL / PostgREST implementation details before returning API errors.
 */
export function sanitizeDatabaseError(
  error: unknown,
  fallbackMessage: string
): { isMissingObject: boolean; safeMessage: string } {
  const raw =
    typeof error === "string"
      ? error
      : error instanceof Error
      ? error.message
      : typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof (error as { message?: unknown }).message === "string"
      ? String((error as { message: string }).message)
      : "";

  if (!raw) {
    return { isMissingObject: false, safeMessage: fallbackMessage };
  }

  if (MISSING_DB_OBJECT_PATTERN.test(raw)) {
    return {
      isMissingObject: true,
      safeMessage:
        "Workspace database setup is incomplete. Please contact your project administrator before creating or loading records.",
    };
  }

  if (INTERNAL_DB_PATTERN.test(raw)) {
    return { isMissingObject: false, safeMessage: fallbackMessage };
  }

  return { isMissingObject: false, safeMessage: fallbackMessage };
}

export function apiSafeDatabaseError(
  code: string,
  error: unknown,
  fallbackMessage: string,
  status = 400
): NextResponse<ApiError> {
  const { isMissingObject, safeMessage } = sanitizeDatabaseError(
    error,
    fallbackMessage
  );
  console.error(`[api:${code}]`, error);
  return apiError(
    isMissingObject ? "WORKSPACE_UNAVAILABLE" : code,
    safeMessage,
    isMissingObject ? 503 : status
  );
}
