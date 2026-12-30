import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import {
  createServerSupabaseClient,
  type ServerCookieWrite,
} from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "@/lib/domain/routing";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "email",
  "recovery",
  "magiclink",
  "invite",
]);

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return value !== null && ALLOWED_OTP_TYPES.has(value as EmailOtpType);
}

/**
 * Inspects the `amr` claim of a freshly exchanged session JWT returned directly
 * over TLS by Supabase Auth (never trusts unverified request cookies).
 * Allows detecting password-recovery flows even when `type=recovery` is omitted
 * from the callback URL.
 */
function hasRecoveryAmrClaim(accessToken: string | null | undefined): boolean {
  if (!accessToken || typeof accessToken !== "string") return false;
  const parts = accessToken.split(".");
  if (parts.length !== 3) return false;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const payload = JSON.parse(
      Buffer.from(padded, "base64").toString("utf8")
    ) as { amr?: unknown };
    if (!Array.isArray(payload.amr)) return false;
    return payload.amr.some((entry) => {
      if (typeof entry === "string") return entry === "recovery";
      return (
        typeof entry === "object" &&
        entry !== null &&
        "method" in entry &&
        (entry as { method?: unknown }).method === "recovery"
      );
    });
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const upstreamError = searchParams.get("error");
  const upstreamErrorCode = searchParams.get("error_code");

  const fallbackNext =
    type === "recovery" ? "/reset-password?recovery=1" : "/welcome";
  let nextPath = sanitizeRedirectPath(searchParams.get("next"), fallbackNext);
  if (type === "recovery" && nextPath === "/settings") {
    nextPath = "/settings?recovery=1";
  }
  if (type === "recovery" && nextPath === "/reset-password") {
    nextPath = "/reset-password?recovery=1";
  }

  const isRecovery = type === "recovery" || nextPath.includes("recovery=1");
  const isConfirmation = type === "signup" || type === "email";
  const pendingCookies: ServerCookieWrite[] = [];

  const buildRedirect = (url: string) => {
    const response = NextResponse.redirect(url);
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    response.headers.set(
      "Cache-Control",
      "private, no-cache, no-store, must-revalidate, max-age=0"
    );
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
    return response;
  };

  const resolveSuccessPath = (
    redirectType?: string | null,
    accessToken?: string | null
  ): string => {
    const detectedRecovery =
      isRecovery ||
      redirectType === "recovery" ||
      hasRecoveryAmrClaim(accessToken);
    if (detectedRecovery) {
      if (nextPath === "/settings" || nextPath === "/settings?recovery=1") {
        return "/settings?recovery=1";
      }
      return "/reset-password?recovery=1";
    }
    return nextPath;
  };

  const errorRedirect = () => {
    if (isRecovery) {
      return buildRedirect(
        `${origin}/reset-password?error=recovery_link_expired`
      );
    }
    if (isConfirmation) {
      return buildRedirect(`${origin}/login?error=confirmation_link_expired`);
    }
    return buildRedirect(`${origin}/login?error=auth_callback_failed`);
  };

  if (upstreamError || upstreamErrorCode) {
    console.warn("[auth:callback] upstream auth error", {
      type: type ?? null,
      error: upstreamError ?? null,
      errorCode: upstreamErrorCode ?? null,
    });
    return errorRedirect();
  }

  if (code) {
    const supabase = await createServerSupabaseClient((cookiesToSet) => {
      pendingCookies.push(...cookiesToSet);
    });
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const targetPath = resolveSuccessPath(
        (data as { redirectType?: string | null } | null)?.redirectType ?? null,
        data?.session?.access_token ?? null
      );
      return buildRedirect(`${origin}${targetPath}`);
    }
    console.warn("[auth:callback] code exchange failed", {
      type: type ?? null,
      code: (error as { code?: unknown }).code ?? null,
      name: error.name ?? null,
    });
    return errorRedirect();
  }

  if (tokenHash && isEmailOtpType(type)) {
    const supabase = await createServerSupabaseClient((cookiesToSet) => {
      pendingCookies.push(...cookiesToSet);
    });
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (!error) {
      const targetPath = resolveSuccessPath(
        null,
        data?.session?.access_token ?? null
      );
      return buildRedirect(`${origin}${targetPath}`);
    }
    console.warn("[auth:callback] otp verify failed", {
      type,
      code: (error as { code?: unknown }).code ?? null,
      name: error.name ?? null,
    });
    return errorRedirect();
  }

  return errorRedirect();
}
