import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mockGetAuthenticatedContext = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  getAuthenticatedContext: (...args: unknown[]) =>
    mockGetAuthenticatedContext(...args),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: (...args: unknown[]) =>
    mockCreateServerSupabaseClient(...args),
}));

import { POST as updatePasswordRoute } from "@/app/api/auth/password/route";
import { GET as authCallbackRoute } from "@/app/auth/callback/route";
import { proxy } from "@/proxy";
import { updatePasswordSchema } from "@/lib/domain/schemas";
import { sanitizeRedirectPath } from "@/lib/domain/routing";

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

const USER_1 = "77777777-7777-4777-8777-777777777777";

describe("Release Hardening: Password Recovery, Update Route & Legacy Cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 9,
      limit: 10,
      windowSeconds: 300,
    });
  });

  it("validates updatePasswordSchema rules cleanly (length, whitespace, confirmation)", () => {
    expect(
      updatePasswordSchema.safeParse({
        newPassword: "short",
        confirmPassword: "short",
      }).success
    ).toBe(false);

    expect(
      updatePasswordSchema.safeParse({
        newPassword: "        ",
        confirmPassword: "        ",
      }).success
    ).toBe(false);

    expect(
      updatePasswordSchema.safeParse({
        newPassword: "ValidPassword123!",
        confirmPassword: "DifferentPassword123!",
      }).success
    ).toBe(false);

    expect(
      updatePasswordSchema.safeParse({
        newPassword: "ValidPassword123!",
        confirmPassword: "ValidPassword123!",
      }).success
    ).toBe(true);
  });

  it("rejects unauthenticated and rate-limited password update requests", async () => {
    mockGetAuthenticatedContext.mockResolvedValue(null);

    const unauthRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mockGetAuthenticatedContext.mockResolvedValue({
      userId: USER_1,
      email: "user@audittrail.example",
      profile: null,
    });
    mockCheckRateLimit.mockResolvedValue({
      allowed: false,
      remaining: 0,
      limit: 10,
      windowSeconds: 300,
    });

    const limitedRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    const limitedJson = await limitedRes.json();
    expect(limitedRes.status).toBe(429);
    expect(limitedJson.code).toBe("RATE_LIMITED");
  });

  it("validates payload and calls supabase.auth.updateUser for authenticated user", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: USER_1,
      email: "user@audittrail.example",
      profile: null,
    });

    const updateUser = vi.fn(async () => ({ error: null }));
    mockCreateServerSupabaseClient.mockResolvedValue({
      auth: { updateUser },
    });

    const badJsonRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        body: "{bad-json",
      })
    );
    expect(badJsonRes.status).toBe(400);
    expect(updateUser).not.toHaveBeenCalled();

    const mismatchRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "MismatchPassword123!",
        }),
      })
    );
    expect(mismatchRes.status).toBe(400);
    expect(updateUser).not.toHaveBeenCalled();

    for (const weak of ["AuditTrail!", "AuditTrail26", "12345678!"]) {
      const weakRes = await updatePasswordRoute(
        new Request("http://localhost:3000/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            newPassword: weak,
            confirmPassword: weak,
          }),
        })
      );
      expect(weakRes.status).toBe(400);
    }
    expect(updateUser).not.toHaveBeenCalled();

    const okRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "AuditTrail@26",
          confirmPassword: "AuditTrail@26",
        }),
      })
    );
    const okJson = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okJson.ok).toBe(true);
    expect(okJson.data.updated).toBe(true);
    expect(updateUser).toHaveBeenCalledWith({
      password: "AuditTrail@26",
    });
  });

  it("sanitizes raw Supabase Auth errors while mapping safe password messages", async () => {
    mockGetAuthenticatedContext.mockResolvedValue({
      userId: USER_1,
      email: "user@audittrail.example",
      profile: null,
    });

    const updateUser = vi.fn();
    mockCreateServerSupabaseClient.mockResolvedValue({
      auth: { updateUser },
    });

    updateUser.mockResolvedValueOnce({
      error: {
        code: "unexpected_failure",
        status: 500,
        message: 'postgres internal auth.users constraint violation "users_pkey"',
      },
    });
    const internalRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    const internalJson = await internalRes.json();
    expect(internalRes.status).toBe(400);
    expect(internalJson.code).toBe("PASSWORD_UPDATE_FAILED");
    expect(internalJson.message).toBe(
      "Unable to update your password right now. Please retry."
    );
    expect(internalJson.message).not.toContain("postgres");
    expect(internalJson.message).not.toContain("auth.users");
    expect(internalJson.message).not.toContain("users_pkey");

    updateUser.mockResolvedValueOnce({
      error: {
        code: "same_password",
        status: 422,
        message: "New password should be different from the old password.",
      },
    });
    const sameRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    const sameJson = await sameRes.json();
    expect(sameRes.status).toBe(400);
    expect(sameJson.message).toBe(
      "Your new password must be different from your current password."
    );

    updateUser.mockResolvedValueOnce({
      error: {
        code: "reauthentication_needed",
        status: 401,
        message: "Password update requires reauthentication",
      },
    });
    const reauthRes = await updatePasswordRoute(
      new Request("http://localhost:3000/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: "ValidPassword123!",
          confirmPassword: "ValidPassword123!",
        }),
      })
    );
    const reauthJson = await reauthRes.json();
    expect(reauthRes.status).toBe(401);
    expect(reauthJson.message).toBe(
      "Please sign in again or reopen your reset link before changing your password."
    );
  });

  it("propagates recovery redirect safely in auth callback and blocks open redirects", async () => {
    expect(sanitizeRedirectPath("/settings?recovery=1")).toBe("/settings?recovery=1");

    const exchangeCodeForSession = vi.fn(async () => ({ error: null }));
    mockCreateServerSupabaseClient.mockResolvedValue({
      auth: { exchangeCodeForSession },
    });

    const recoveryReq = new NextRequest(
      "https://audittrail-one.vercel.app/auth/callback?code=abc123&type=recovery"
    );
    const recoveryRes = await authCallbackRoute(recoveryReq);
    expect(recoveryRes.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/reset-password?recovery=1"
    );

    const openRedirectReq = new NextRequest(
      "https://audittrail-one.vercel.app/auth/callback?code=abc123&next=https://evil.example"
    );
    const openRedirectRes = await authCallbackRoute(openRedirectReq);
    expect(openRedirectRes.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/welcome"
    );
  });

  it("detects recovery from PKCE redirectType or JWT amr claim even without ?type=recovery and attaches cookies to redirect", async () => {
    const recoveryJwt = makeFakeJwt({
      amr: [{ method: "recovery", timestamp: 1735560000 }],
    });
    const passwordJwt = makeFakeJwt({
      amr: [{ method: "password", timestamp: 1735560000 }],
    });

    mockCreateServerSupabaseClient.mockImplementationOnce(
      async (
        onCookiesSet?: (
          cookies: Array<{
            name: string;
            value: string;
            options: Record<string, unknown>;
          }>
        ) => void
      ) => ({
        auth: {
          exchangeCodeForSession: vi.fn(async () => {
            onCookiesSet?.([
              {
                name: "sb-test-auth-token",
                value: "session-cookie-value",
                options: { path: "/", httpOnly: false, sameSite: "lax" },
              },
            ]);
            return {
              data: {
                redirectType: "recovery",
                session: { access_token: passwordJwt },
              },
              error: null,
            };
          }),
        },
      })
    );

    const pkceRes = await authCallbackRoute(
      new NextRequest("https://audittrail-one.vercel.app/auth/callback?code=pkce_123")
    );
    expect(pkceRes.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/reset-password?recovery=1"
    );
    expect(pkceRes.headers.get("cache-control")).toContain("no-store");
    expect(pkceRes.cookies.get("sb-test-auth-token")?.value).toBe(
      "session-cookie-value"
    );

    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: {
        exchangeCodeForSession: vi.fn(async () => ({
          data: {
            redirectType: null,
            session: { access_token: recoveryJwt },
          },
          error: null,
        })),
      },
    });
    const amrRes = await authCallbackRoute(
      new NextRequest("https://audittrail-one.vercel.app/auth/callback?code=amr_123")
    );
    expect(amrRes.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/reset-password?recovery=1"
    );

    mockCreateServerSupabaseClient.mockResolvedValueOnce({
      auth: {
        exchangeCodeForSession: vi.fn(async () => ({
          data: {
            redirectType: null,
            session: { access_token: passwordJwt },
          },
          error: null,
        })),
      },
    });
    const nonRecoveryRes = await authCallbackRoute(
      new NextRequest("https://audittrail-one.vercel.app/auth/callback?code=login_123")
    );
    expect(nonRecoveryRes.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/welcome"
    );

    const untypedOtpExpired = await authCallbackRoute(
      new NextRequest(
        "https://audittrail-one.vercel.app/auth/callback?error=access_denied&error_code=otp_expired"
      )
    );
    expect(untypedOtpExpired.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/login?error=auth_callback_failed"
    );
  });

  it("forwards Site-URL fallback auth params on / to /auth/callback via proxy.ts and uses exact callback URLs", async () => {
    const codeFallback = await proxy(
      new NextRequest(
        "https://audittrail-one.vercel.app/?code=fb_123&extra_ignored=nope"
      )
    );
    expect(codeFallback.status).toBe(307);
    expect(codeFallback.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/auth/callback?code=fb_123"
    );

    const otpFallback = await proxy(
      new NextRequest(
        "https://audittrail-one.vercel.app/?token_hash=th_1&type=recovery"
      )
    );
    expect(otpFallback.status).toBe(307);
    expect(otpFallback.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/auth/callback?token_hash=th_1&type=recovery"
    );

    const expiredFallback = await proxy(
      new NextRequest(
        "https://audittrail-one.vercel.app/?error=access_denied&error_code=otp_expired"
      )
    );
    expect(expiredFallback.status).toBe(307);
    expect(expiredFallback.headers.get("location")).toBe(
      "https://audittrail-one.vercel.app/auth/callback?error=access_denied&error_code=otp_expired"
    );

    const normalHome = await proxy(
      new NextRequest("https://audittrail-one.vercel.app/")
    );
    expect(normalHome.headers.get("location")).toBeNull();

    const authPortalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/auth/auth-portal.tsx"),
      "utf8"
    );
    expect(authPortalSrc).toContain(
      "redirectTo: `${window.location.origin}/auth/callback`"
    );
    expect(authPortalSrc).not.toContain("/auth/callback?type=recovery");

    const adminServerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "lib/server/admin.ts"),
      "utf8"
    );
    expect(adminServerSrc).toContain("redirectTo: `${baseUrl}/auth/callback`");
    expect(adminServerSrc).not.toContain("/auth/callback?type=invite");

    const resetPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "app/reset-password/page.tsx"),
      "utf8"
    );
    expect(resetPageSrc).toContain("await connection()");
  });

  it("confirms legacy transitional lib/supabase.ts is removed with zero remaining code imports", () => {
    const repoRoot = process.cwd();
    expect(fs.existsSync(path.resolve(repoRoot, "lib/supabase.ts"))).toBe(false);

    for (const dir of ["app", "components", "lib"]) {
      const base = path.resolve(repoRoot, dir);
      const stack = [base];
      while (stack.length > 0) {
        const current = stack.pop()!;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (/\.(ts|tsx)$/.test(entry.name)) {
            const content = fs.readFileSync(full, "utf8");
            expect(content, `Stale import in ${full}`).not.toMatch(
              /['"]@\/lib\/supabase['"]/
            );
          }
        }
      }
    }
  });
});
