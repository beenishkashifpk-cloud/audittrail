import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Next.js 16 Request Proxy (replaces legacy middleware.ts).
 * Refreshes Supabase Auth cookies on matched routes.
 * Note: Full route-level authorization & project membership checks are always
 * enforced server-side inside pages, Route Handlers, and PostgreSQL RLS.
 */
export async function proxy(request: NextRequest) {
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
