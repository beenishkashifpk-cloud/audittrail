import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const upstreamError = searchParams.get("error");
  const upstreamErrorCode = searchParams.get("error_code");

  const fallbackNext =
    type === "recovery" ? "/reset-password?recovery=1" : "/manager";
  let nextPath = sanitizeRedirectPath(searchParams.get("next"), fallbackNext);
  if (type === "recovery" && nextPath === "/settings") {
    nextPath = "/settings?recovery=1";
  }
  if (type === "recovery" && nextPath === "/reset-password") {
    nextPath = "/reset-password?recovery=1";
  }

  const isRecovery = type === "recovery" || nextPath.includes("recovery=1");
  const isConfirmation =
    type === "signup" || type === "email" || upstreamErrorCode === "otp_expired";

  const errorRedirect = () => {
    if (isRecovery) {
      return NextResponse.redirect(
        `${origin}/reset-password?error=recovery_link_expired`
      );
    }
    if (isConfirmation) {
      return NextResponse.redirect(
        `${origin}/login?error=confirmation_link_expired`
      );
    }
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  };

  if (upstreamError || upstreamErrorCode) {
    return errorRedirect();
  }

  if (code) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${nextPath}`);
    }
    return errorRedirect();
  }

  if (tokenHash && isEmailOtpType(type)) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (!error) {
      return NextResponse.redirect(`${origin}${nextPath}`);
    }
    return errorRedirect();
  }

  return errorRedirect();
}
