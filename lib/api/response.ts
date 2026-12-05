import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import type { ApiError, ApiSuccess } from "@/lib/domain/types";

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
