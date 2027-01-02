import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mockCreateServerSupabaseClient = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => mockCreateServerSupabaseClient(),
}));

import { GET as authCallbackRoute } from "@/app/auth/callback/route";
import {
  buildSignUpConfirmationFeedback,
  mapAuthError,
  mapCallbackError,
} from "@/lib/domain/auth-feedback";
import { evaluatePasswordPolicy } from "@/lib/domain/password-policy";
import {
  loginSchema,
  resetRequestSchema,
  signUpSchema,
  signUpWithConfirmSchema,
  updatePasswordSchema,
} from "@/lib/domain/schemas";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Auth feedback mapping, callback hardening, and portal accessibility invariants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps email_not_confirmed to friendly verification guidance with resend action", () => {
    const res = mapAuthError(
      { code: "email_not_confirmed", message: "Email not confirmed" },
      "login"
    );
    expect(res.kind).toBe("email_not_confirmed");
    expect(res.showResendVerification).toBe(true);
    expect(res.title).toBe("Email Verification Required");
    expect(res.message).not.toBe("Email not confirmed");
  });

  it("maps invalid credentials, rate limits, duplicate users, weak passwords, and generic errors safely", () => {
    const invalidCreds = mapAuthError(
      { message: "Invalid login credentials" },
      "login"
    );
    expect(invalidCreds.kind).toBe("invalid_credentials");
    expect(invalidCreds.showResendVerification).toBe(false);

    const rateLimited = mapAuthError(
      {
        status: 429,
        code: "over_email_send_rate_limit",
        message: "For security purposes, you can only request this after 58 seconds.",
      },
      "signup"
    );
    expect(rateLimited.kind).toBe("rate_limited");
    expect(rateLimited.showResendVerification).toBe(false);
    expect(rateLimited.message.toLowerCase()).toContain("smtp");

    const exists = mapAuthError(
      { code: "user_already_exists", message: "User already registered" },
      "signup"
    );
    expect(exists.kind).toBe("user_already_exists");

    const weak = mapAuthError(
      { code: "weak_password", message: "Password should be at least 6 characters" },
      "signup"
    );
    expect(weak.kind).toBe("weak_password");

    const disabled = mapAuthError(
      { code: "signup_disabled", message: "Signups not allowed for this instance" },
      "signup"
    );
    expect(disabled.kind).toBe("signup_disabled");

    const generic = mapAuthError(
      { message: 'FATAL: relation "auth.users" internal postgres detail' },
      "login"
    );
    expect(generic.kind).toBe("generic");
    expect(generic.message).not.toContain("auth.users");
    expect(generic.message).not.toContain("postgres");
  });

  it("maps callback error query parameters to appropriate modes and actions", () => {
    const recovery = mapCallbackError("recovery_link_expired");
    expect(recovery?.suggestedMode).toBe("reset");
    expect(recovery?.showResendVerification).toBe(false);

    const confirm = mapCallbackError("confirmation_link_expired");
    expect(confirm?.suggestedMode).toBe("login");
    expect(confirm?.showResendVerification).toBe(true);

    const failed = mapCallbackError("auth_callback_failed");
    expect(failed?.suggestedMode).toBe("login");
    expect(failed?.showResendVerification).toBe(true);

    expect(mapCallbackError("unknown_custom_error")).toBeNull();
    expect(mapCallbackError(null)).toBeNull();
  });

  it("builds honest signup verification feedback without falsely claiming delivery succeeded", () => {
    const feedback = buildSignUpConfirmationFeedback("user@example.com");
    expect(feedback.message).toContain("user@example.com");
    expect(feedback.message.toLowerCase()).toContain("verification is required");
    expect(feedback.detail.toLowerCase()).toContain("if this email is new");
    expect(feedback.detail.toLowerCase()).toContain("email delivery is configured");
    expect(feedback.message.toLowerCase()).not.toContain("has been sent");
  });

  it("handles token_hash OTP recovery, expired links, and open-redirect blocking in auth callback", async () => {
    const verifyOtp = vi.fn(async () => ({ error: null }));
    const exchangeCodeForSession = vi.fn(async () => ({
      error: { message: "expired" },
    }));
    mockCreateServerSupabaseClient.mockResolvedValue({
      auth: { verifyOtp, exchangeCodeForSession },
    });

    const otpReq = new NextRequest(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/auth/callback?token_hash=hash_123&type=recovery"
    );
    const otpRes = await authCallbackRoute(otpReq);
    expect(verifyOtp).toHaveBeenCalledWith({
      token_hash: "hash_123",
      type: "recovery",
    });
    expect(otpRes.headers.get("location")).toBe(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/reset-password?recovery=1"
    );

    const expiredRecoveryReq = new NextRequest(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/auth/callback?code=bad&type=recovery"
    );
    const expiredRecoveryRes = await authCallbackRoute(expiredRecoveryReq);
    expect(expiredRecoveryRes.headers.get("location")).toBe(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/reset-password?error=recovery_link_expired"
    );

    const expiredConfirmReq = new NextRequest(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/auth/callback?error=access_denied&error_code=otp_expired&type=signup"
    );
    const expiredConfirmRes = await authCallbackRoute(expiredConfirmReq);
    expect(expiredConfirmRes.headers.get("location")).toBe(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/login?error=confirmation_link_expired"
    );

    verifyOtp.mockResolvedValueOnce({ error: null });
    const openRedirectReq = new NextRequest(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/auth/callback?token_hash=hash_456&type=signup&next=https://evil.example"
    );
    const openRedirectRes = await authCallbackRoute(openRedirectReq);
    expect(openRedirectRes.headers.get("location")).toBe(
      "https://audittrail-git-b-docs-and-demo-prep-beenishkashifpk-6573.vercel.app/welcome"
    );
  });

  it("enforces AuthPortal redesign, /reset-password route, and accessibility invariants", () => {
    const resetPage = readRepoFile("app/reset-password/page.tsx");
    const portal = readRepoFile("components/auth/auth-portal.tsx");
    const settings = readRepoFile("components/settings/settings-client.tsx");

    expect(resetPage).toContain('initialMode="reset"');
    expect(resetPage).toContain("AuthPortal");

    expect(portal).toContain("grid-cols-3");
    expect(portal).toContain('role="tablist"');
    expect(portal).toContain('role="tabpanel"');
    expect(portal).toContain("aria-controls={`auth-panel-${tab.id}`}");
    expect(portal).toContain('aria-labelledby="auth-tab-login"');
    expect(portal).toContain('aria-labelledby="auth-tab-signup"');
    expect(portal).toContain('aria-labelledby="auth-tab-reset"');
    expect(portal).toContain("aria-pressed={showPassword}");
    expect(portal).toContain("supabase.auth.resend(");
    expect(portal).toContain("redirectTo: `${window.location.origin}/auth/callback`");
    expect(portal).not.toContain("/auth/callback?type=recovery");
    expect(portal).toContain("if (loading || resending) return;");
    expect(portal).not.toContain("Rida Hassan");
    expect(portal).not.toContain("setFeedback(signInError.message)");

    expect(settings).toContain('href="/reset-password"');
    expect(settings).toContain("Request a new reset link");
    expect(settings).toContain("PasswordPolicyChecklist");
    expect(portal).toContain("PasswordPolicyChecklist");
    expect(portal).toContain("confirmPassword");
    expect(portal).toContain("e.g. Alex Rivera");
    expect(portal).toContain("PASSWORD_EXAMPLE_PLACEHOLDER");
    expect(portal).toContain("resetPasswordForEmail");
    const callbackRoute = fs.readFileSync(
      path.resolve(process.cwd(), "app/auth/callback/route.ts"),
      "utf8"
    );
    expect(callbackRoute).toContain("/reset-password?recovery=1");
    expect(portal).toContain('fetch("/api/auth/password"');
  });

  it("enforces password complexity across evaluatePasswordPolicy, signup, and reset schemas while leaving login legacy-compatible", () => {
    const invalidPasswords = [
      { value: "Ab1!", expectedMsg: "at least 8 characters" },
      { value: "Abcd12!", expectedMsg: "at least 8 characters" },
      { value: "        ", expectedMsg: "whitespace" },
      { value: "12345678!", expectedMsg: "letter" },
      { value: "AuditTrail!", expectedMsg: "number" },
      { value: "AuditTrail26", expectedMsg: "special character" },
      { value: `Aa1!${"x".repeat(125)}`, expectedMsg: "128 characters" },
    ];

    for (const { value, expectedMsg } of invalidPasswords) {
      const evaluated = evaluatePasswordPolicy(value);
      expect(evaluated.valid, `expected invalid: ${value}`).toBe(false);
      expect(evaluated.firstFailureMessage?.toLowerCase()).toContain(expectedMsg);
      expect(
        updatePasswordSchema.safeParse({
          newPassword: value,
          confirmPassword: value,
        }).success
      ).toBe(false);
      expect(
        signUpWithConfirmSchema.safeParse({
          fullName: "Alex Rivera",
          email: "alex@example.com",
          password: value,
          confirmPassword: value,
        }).success
      ).toBe(false);
    }

    const validPasswords = [
      "AuditTrail@26",
      "lowercase1!",
      "UPPERCASE9#",
      "Mix3d$Pass",
    ];

    for (const value of validPasswords) {
      expect(evaluatePasswordPolicy(value).valid, `expected valid: ${value}`).toBe(
        true
      );
      expect(
        signUpWithConfirmSchema.safeParse({
          fullName: "  Alex Rivera  ",
          email: "  alex@example.com  ",
          password: value,
          confirmPassword: value,
        }).success
      ).toBe(true);
      expect(
        updatePasswordSchema.safeParse({
          newPassword: value,
          confirmPassword: value,
        }).success
      ).toBe(true);
    }

    // Confirm password mismatch rejected
    expect(
      signUpWithConfirmSchema.safeParse({
        fullName: "Alex Rivera",
        email: "alex@example.com",
        password: "AuditTrail@26",
        confirmPassword: "AuditTrail@27",
      }).success
    ).toBe(false);

    // Login keeps legacy password compatibility and trims email whitespace
    const legacyLogin = loginSchema.safeParse({
      email: "  legacy.user@example.com  ",
      password: "legacypassword",
    });
    expect(legacyLogin.success).toBe(true);
    if (legacyLogin.success) {
      expect(legacyLogin.data.email).toBe("legacy.user@example.com");
    }
    expect(
      loginSchema.safeParse({
        email: "not-an-email",
        password: "old123",
      }).success
    ).toBe(false);

    // Reset email trims whitespace and rejects malformed emails
    const validReset = resetRequestSchema.safeParse({
      email: "  member@example.com  ",
    });
    expect(validReset.success).toBe(true);
    if (validReset.success) {
      expect(validReset.data.email).toBe("member@example.com");
    }
    expect(resetRequestSchema.safeParse({ email: "bad-email" }).success).toBe(
      false
    );

    // Name rejects empty/whitespace only, accepts single-char & international names
    expect(
      signUpSchema.safeParse({
        fullName: "   ",
        email: "alex@example.com",
        password: "AuditTrail@26",
      }).success
    ).toBe(false);
    for (const name of ["Li", "O'Connor", "  Alex Rivera  "]) {
      const parsed = signUpSchema.safeParse({
        fullName: name,
        email: "  alex@example.com  ",
        password: "AuditTrail@26",
      });
      expect(parsed.success, `expected valid name: ${name}`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.fullName).toBe(name.trim());
        expect(parsed.data.email).toBe("alex@example.com");
      }
    }
  });
});
