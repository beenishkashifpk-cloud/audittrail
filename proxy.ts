import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 Request Proxy (replaces legacy middleware.ts).
 * Refreshes Supabase Auth cookies on matched routes.
 * Note: Full route-level authorization & project membership checks are always
 * enforced server-side inside pages, Route Handlers, and PostgreSQL RLS.
 */
const ALLOWED_AUTH_CALLBACK_PARAMS = [
  "code",
  "token_hash",
  "type",
  "next",
  "error",
  "error_code",
  "sb_flow_id",
] as const;

export async function proxy(request: NextRequest) {
  // Forward auth callback params that Supabase fell back onto the bare Site URL (`/`)
  // straight to `/auth/callback` so recovery and confirmation links are never dropped.
  if (request.nextUrl.pathname === "/") {
    const sp = request.nextUrl.searchParams;
    const hasAuthCode = sp.has("code");
    const hasOtp = sp.has("token_hash") && sp.has("type");
    const hasAuthError =
      sp.get("error_code") === "otp_expired" ||
      sp.get("error") === "access_denied";
    if (hasAuthCode || hasOtp || hasAuthError) {
      const callbackUrl = new URL("/auth/callback", request.nextUrl.origin);
      for (const key of ALLOWED_AUTH_CALLBACK_PARAMS) {
        const value = sp.get(key);
        if (value !== null) {
          callbackUrl.searchParams.set(key, value);
        }
      }
      return NextResponse.redirect(callbackUrl);
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next({ request });
  }

  // Skip remote auth refresh when no Supabase session cookie is present.
  const hasSupabaseSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));
  if (!hasSupabaseSessionCookie) {
    return NextResponse.next({ request });
  }

  // Route Handler /api/auth/me calls supabase.auth.getUser() directly and
  // persists refreshed cookies itself; avoid a duplicate WAN round-trip here.
  if (request.nextUrl.pathname === "/api/auth/me") {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // Verify JWT locally via cached JWKS (ES256) and refresh only if expiring soon.
  // Avoids a duplicate Auth WAN round-trip per navigation; getClaims() falls back to
  // getUser() automatically for symmetric JWTs, and every page/API still runs getUser().
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
