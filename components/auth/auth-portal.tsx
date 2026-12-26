"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  Users,
} from "lucide-react";
import { Alert, BrandLogo, Button } from "@/components/ui";
import { PasswordPolicyChecklist } from "@/components/auth/password-policy-checklist";
import {
  buildSignUpConfirmationFeedback,
  mapAuthError,
  mapCallbackError,
  type AuthMode,
} from "@/lib/domain/auth-feedback";
import { PASSWORD_EXAMPLE_PLACEHOLDER } from "@/lib/domain/password-policy";
import { sanitizeRedirectPath } from "@/lib/domain/routing";
import {
  loginSchema,
  resetRequestSchema,
  signUpWithConfirmSchema,
  updatePasswordSchema,
} from "@/lib/domain/schemas";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";

export interface AuthPortalProps {
  initialMode?: AuthMode;
  supabaseConfigured: boolean;
  hasRecoverySession?: boolean;
  recoveryEmail?: string | null;
}

type FieldErrors = Partial<
  Record<
    | "fullName"
    | "email"
    | "password"
    | "confirmPassword"
    | "newPassword"
    | "confirmNewPassword",
    string
  >
>;

type FeedbackState = {
  tone: "info" | "success" | "warning" | "danger";
  title: string;
  message: string;
};

const RESEND_COOLDOWN_SECONDS = 60;

function isAuthMode(value: string | null): value is AuthMode {
  return value === "login" || value === "signup" || value === "reset";
}

const trustHighlights = [
  {
    icon: Lock,
    title: "Private evidence storage",
    desc: "Photos stay private and open only through authorized links.",
  },
  {
    icon: Users,
    title: "Role-based project access",
    desc: "Manager, Worker, and Client views match assigned projects.",
  },
  {
    icon: ClipboardCheck,
    title: "Auditable review history",
    desc: "Approvals and rework reasons stay preserved per milestone.",
  },
];

export function AuthPortal({
  initialMode = "login",
  supabaseConfigured,
  hasRecoverySession = false,
  recoveryEmail = null,
}: AuthPortalProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const wantsRecovery = searchParams.get("recovery") === "1";

  const initialCallbackError = React.useMemo(() => {
    const mapped = mapCallbackError(searchParams.get("error"));
    if (mapped) return mapped;
    if (wantsRecovery && !hasRecoverySession) {
      return mapCallbackError("recovery_link_expired");
    }
    return null;
  }, [searchParams, wantsRecovery, hasRecoverySession]);

  const [mode, setMode] = React.useState<AuthMode>(() => {
    const modeParam = searchParams.get("mode");
    if (isAuthMode(modeParam)) return modeParam;
    if (wantsRecovery) return "reset";
    if (initialCallbackError) return initialCallbackError.suggestedMode;
    return initialMode;
  });
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] =
    React.useState(false);
  const [recoverySessionActive, setRecoverySessionActive] = React.useState(
    () => Boolean(wantsRecovery && hasRecoverySession)
  );
  const [recoveryCompleted, setRecoveryCompleted] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [resendCooldown, setResendCooldown] = React.useState(0);
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [feedback, setFeedback] = React.useState<FeedbackState | null>(() =>
    initialCallbackError
      ? {
          tone: "danger",
          title: initialCallbackError.title,
          message: initialCallbackError.message,
        }
      : null
  );
  const [showResendVerification, setShowResendVerification] = React.useState(
    () => initialCallbackError?.showResendVerification ?? false
  );
  const [resendFeedback, setResendFeedback] = React.useState<{
    tone: "info" | "danger";
    message: string;
  } | null>(null);
  const [signUpPendingEmail, setSignUpPendingEmail] = React.useState<
    string | null
  >(null);

  const nextParam = searchParams.get("next");

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  React.useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = createBrowserSupabaseClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("reset");
        setFeedback(null);
        setFieldErrors({});
        setRecoveryCompleted(false);
        setRecoverySessionActive(true);
      }
    });
    return () => subscription.unsubscribe();
  }, [supabaseConfigured]);

  const clearFieldError = (field: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFieldErrors({});
    setFeedback(null);
    setResendFeedback(null);
    setShowResendVerification(false);
    setSignUpPendingEmail(null);
    if (nextMode !== "reset") {
      setRecoveryCompleted(false);
    }
  };

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    if (loading || resending) return;

    setFeedback(null);
    setResendFeedback(null);
    setShowResendVerification(false);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === "email" || key === "password") && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFeedback({
        tone: "danger",
        title: "Check Your Details",
        message:
          parsed.error.issues[0]?.message ?? "Check your email and password.",
      });
      return;
    }

    if (!supabaseConfigured) {
      setFeedback({
        tone: "warning",
        title: "Sign-In Temporarily Unavailable",
        message:
          "Workspace sign-in is temporarily unavailable while project services are being configured.",
      });
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (signInError) {
        const mapped = mapAuthError(signInError, "login");
        setFeedback({
          tone: mapped.kind === "rate_limited" ? "warning" : "danger",
          title: mapped.title,
          message: mapped.message,
        });
        setShowResendVerification(mapped.showResendVerification);
        return;
      }

      // Resolve workspace route strictly from server-verified project memberships
      let destination = sanitizeRedirectPath(nextParam, "/welcome");
      if (!nextParam) {
        const meRes = await fetch("/api/auth/me");
        if (meRes.ok) {
          const meJson = await meRes.json().catch(() => null);
          if (meJson?.ok && meJson.data?.defaultWorkspace) {
            destination = sanitizeRedirectPath(
              meJson.data.defaultWorkspace,
              "/welcome"
            );
          }
        }
      }

      router.push(destination);
      router.refresh();
    } catch {
      const mapped = mapAuthError({ message: "failed to fetch" }, "login");
      setFeedback({
        tone: "danger",
        title: mapped.title,
        message: mapped.message,
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(event: React.FormEvent) {
    event.preventDefault();
    if (loading || resending) return;

    setFeedback(null);
    setResendFeedback(null);
    setShowResendVerification(false);
    setFieldErrors({});

    const parsed = signUpWithConfirmSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
    });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (
          (key === "fullName" ||
            key === "email" ||
            key === "password" ||
            key === "confirmPassword") &&
          !nextErrors[key]
        ) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFeedback({
        tone: "danger",
        title: "Check Your Details",
        message:
          parsed.error.issues[0]?.message ?? "Please complete all fields.",
      });
      return;
    }

    if (!supabaseConfigured) {
      setFeedback({
        tone: "warning",
        title: "Registration Temporarily Unavailable",
        message:
          "Account registration is temporarily unavailable while project services are being configured.",
      });
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const redirectTo = `${window.location.origin}/auth/callback`;
      // SECURITY: Never send a role claim from public signup; DB trigger enforces 'member'
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          data: { full_name: parsed.data.fullName },
          emailRedirectTo: redirectTo,
        },
      });

      if (signUpError) {
        const mapped = mapAuthError(signUpError, "signup");
        setFeedback({
          tone: mapped.kind === "rate_limited" ? "warning" : "danger",
          title: mapped.title,
          message: mapped.message,
        });
        return;
      }

      if (data.session) {
        router.push("/welcome");
        router.refresh();
        return;
      }

      setEmail(parsed.data.email);
      setPassword("");
      setConfirmPassword("");
      setSignUpPendingEmail(parsed.data.email);
      setShowResendVerification(true);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch {
      const mapped = mapAuthError({ message: "failed to fetch" }, "signup");
      setFeedback({
        tone: "danger",
        title: mapped.title,
        message: mapped.message,
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(event: React.FormEvent) {
    event.preventDefault();
    if (loading || resending) return;

    setFeedback(null);
    setResendFeedback(null);
    setFieldErrors({});

    const parsed = resetRequestSchema.safeParse({ email });
    if (!parsed.success) {
      const message =
        parsed.error.issues[0]?.message ?? "Enter a valid email address.";
      setFieldErrors({ email: message });
      setFeedback({
        tone: "danger",
        title: "Check Your Email",
        message,
      });
      return;
    }

    if (!supabaseConfigured) {
      setFeedback({
        tone: "warning",
        title: "Password Reset Unavailable",
        message:
          "Password reset is temporarily unavailable while project services are being configured.",
      });
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        parsed.data.email,
        {
          redirectTo: `${window.location.origin}/auth/callback?type=recovery&next=${encodeURIComponent(
            "/reset-password?recovery=1"
          )}`,
        }
      );

      if (resetError) {
        const mapped = mapAuthError(resetError, "reset");
        setFeedback({
          tone: mapped.kind === "rate_limited" ? "warning" : "danger",
          title: mapped.title,
          message: mapped.message,
        });
        return;
      }

      setEmail(parsed.data.email);
      setFeedback({
        tone: "success",
        title: "Reset Request Received",
        message: `If an account exists for ${parsed.data.email} and email delivery is configured for this environment, a password reset link will arrive shortly. Check your inbox and spam folder.`,
      });
    } catch {
      const mapped = mapAuthError({ message: "failed to fetch" }, "reset");
      setFeedback({
        tone: "danger",
        title: mapped.title,
        message: mapped.message,
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleRecoveryPasswordUpdate(event: React.FormEvent) {
    event.preventDefault();
    if (loading || resending) return;

    setFeedback(null);
    setFieldErrors({});

    const parsed = updatePasswordSchema.safeParse({
      newPassword,
      confirmPassword: confirmNewPassword,
    });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "newPassword" && !nextErrors.newPassword) {
          nextErrors.newPassword = issue.message;
        }
        if (key === "confirmPassword" && !nextErrors.confirmNewPassword) {
          nextErrors.confirmNewPassword = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setFeedback({
        tone: "danger",
        title: "Check Your New Password",
        message:
          parsed.error.issues[0]?.message ??
          "Check your new password and confirmation.",
      });
      return;
    }

    if (!supabaseConfigured) {
      setFeedback({
        tone: "warning",
        title: "Password Reset Unavailable",
        message:
          "Password reset is temporarily unavailable while project services are being configured.",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.ok) {
        if (res.status === 401) {
          setRecoverySessionActive(false);
          const expired = mapCallbackError("recovery_link_expired");
          setFeedback({
            tone: "danger",
            title: expired?.title ?? "Reset Link Expired or Invalid",
            message:
              expired?.message ??
              "This password reset link has expired. Enter your email to request a new link.",
          });
          return;
        }

        setFeedback({
          tone: "danger",
          title: "Unable to Update Password",
          message:
            typeof json?.message === "string"
              ? json.message
              : "Unable to update your password right now. Please try again.",
        });
        return;
      }

      await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
      setNewPassword("");
      setConfirmNewPassword("");
      if (recoveryEmail) {
        setEmail(recoveryEmail);
      }
      setRecoverySessionActive(false);
      setRecoveryCompleted(true);
      setFeedback(null);
    } catch {
      setFeedback({
        tone: "danger",
        title: "Connection Issue",
        message: "Unable to update your password right now. Please try again.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (loading || resending || resendCooldown > 0) return;

    setResendFeedback(null);
    const targetEmail = (signUpPendingEmail ?? email).trim();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setFieldErrors((prev) => ({
        ...prev,
        email: "Enter the email address you registered with.",
      }));
      setResendFeedback({
        tone: "danger",
        message: "Enter your registered email address before requesting a new link.",
      });
      return;
    }

    if (!supabaseConfigured) {
      setResendFeedback({
        tone: "danger",
        message:
          "Verification emails are temporarily unavailable while project services are being configured.",
      });
      return;
    }

    setResending(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (resendError) {
        const mapped = mapAuthError(resendError, "resend");
        setResendFeedback({
          tone: "danger",
          message: mapped.message,
        });
        return;
      }

      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setResendFeedback({
        tone: "info",
        message: `Verification request submitted for ${targetEmail}. If email delivery is configured for this environment, a fresh link will arrive shortly. Check spam, or contact your workspace admin if it does not arrive.`,
      });
    } catch {
      const mapped = mapAuthError({ message: "failed to fetch" }, "resend");
      setResendFeedback({
        tone: "danger",
        message: mapped.message,
      });
    } finally {
      setResending(false);
    }
  }

  const inputBaseClass =
    "h-11 w-full rounded-lg border bg-surface text-sm text-ink placeholder:text-ink-muted transition-colors hover:border-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted";

  const signUpConfirmation = signUpPendingEmail
    ? buildSignUpConfirmationFeedback(signUpPendingEmail)
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:grid lg:grid-cols-12">
      {/* Compact mobile brand bar */}
      <header className="flex items-center justify-between border-b border-white/10 bg-navy px-4 py-3 text-on-navy sm:px-6 lg:hidden">
        <Link href="/" aria-label="AuditTrail Home">
          <BrandLogo size="sm" tone="dark" />
        </Link>
        <Link
          href="/"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-on-navy-surface transition-colors hover:bg-navy-surface hover:text-on-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* Desktop Left Brand & Security Panel */}
      <aside className="relative hidden overflow-hidden bg-navy p-10 text-on-navy lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(30,64,175,0.28),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(15,118,110,0.20),transparent_55%)]"
        />
        <div className="relative z-10 flex items-center justify-between">
          <Link href="/" aria-label="AuditTrail Home">
            <BrandLogo size="md" tone="dark" />
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs font-medium text-on-navy-surface transition-colors hover:bg-white/10 hover:text-on-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <p className="inline-flex items-center gap-2 rounded-full border border-[#5EEAD4]/25 bg-[#0f766e]/20 px-3 py-1 text-xs font-semibold text-[#99F6E4]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Construction &amp; solar verification</span>
          </p>

          <div className="space-y-3">
            <h2 className="font-headline text-3xl leading-[1.14] font-bold tracking-tight text-on-navy">
              Clear evidence for every project milestone.
            </h2>
            <p className="text-[15px] leading-relaxed text-on-navy-surface/90">
              Manage sites, capture field photos, review verification signals,
              and share approved progress with clients.
            </p>
          </div>

          <ul className="space-y-4 border-t border-white/10 pt-6">
            {trustHighlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-[#5EEAD4]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-on-navy">
                      {item.title}
                    </p>
                    <p className="text-xs leading-relaxed text-on-navy-surface/80">
                      {item.desc}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative z-10 max-w-md text-xs leading-relaxed text-on-navy-surface/70">
          Evidence checks assist review; Managers make final decisions.
        </p>
      </aside>

      {/* Right Authentication Form Column */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 lg:col-span-7 lg:px-12 lg:py-12">
        <div className="w-full max-w-[448px] rounded-2xl border border-slate-200/90 bg-surface p-5 shadow-[var(--shadow-elevated)] ring-1 ring-slate-900/[0.03] sm:p-8">
          {/* Equal-width 3-column mode tablist */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-6 grid grid-cols-3 gap-1 rounded-xl bg-subtle p-1"
          >
            {(
              [
                { id: "login", label: "Sign In" },
                { id: "signup", label: "Create Account" },
                { id: "reset", label: "Reset" },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`auth-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`auth-panel-${tab.id}`}
                  onClick={() => switchMode(tab.id)}
                  className={cn(
                    "flex min-h-[40px] items-center justify-center rounded-lg px-1.5 py-2 text-center text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer sm:px-2 sm:text-[13px]",
                    active
                      ? "bg-surface text-ink shadow-xs ring-1 ring-slate-900/5"
                      : "text-ink-secondary hover:text-ink"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {!supabaseConfigured && (
            <Alert
              tone="warning"
              title="Sign-In Temporarily Unavailable"
              className="mb-5"
            >
              Workspace authentication is not connected yet. Please try again
              after project configuration is complete.
            </Alert>
          )}

          {feedback && !signUpConfirmation && (
            <Alert tone={feedback.tone} title={feedback.title} className="mb-5">
              <p>{feedback.message}</p>
              {showResendVerification && mode === "login" && (
                <div className="mt-3 space-y-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={resending}
                    disabled={loading || resending || resendCooldown > 0}
                    onClick={handleResendVerification}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {resendCooldown > 0
                      ? `Resend available in ${resendCooldown}s`
                      : "Resend verification email"}
                  </Button>
                  {resendFeedback && (
                    <p
                      role="status"
                      className={cn(
                        "text-xs leading-relaxed",
                        resendFeedback.tone === "danger"
                          ? "text-danger"
                          : "text-ink"
                      )}
                    >
                      {resendFeedback.message}
                    </p>
                  )}
                </div>
              )}
            </Alert>
          )}

          {/* Panel 1: Sign In */}
          {mode === "login" && (
            <section
              id="auth-panel-login"
              role="tabpanel"
              aria-labelledby="auth-tab-login"
              className="flex flex-col gap-5"
            >
              <div className="space-y-1">
                <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
                  Sign in to AuditTrail
                </h1>
                <p className="text-sm text-ink-secondary">
                  Access your assigned Manager, Worker, or Client workspace.
                </p>
              </div>

              <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-ink"
                  >
                    Work Email
                  </label>
                  <div className="relative flex items-center">
                    <Mail
                      className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={loading}
                      value={email}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={
                        fieldErrors.email ? "login-email-error" : undefined
                      }
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError("email");
                      }}
                      placeholder="name@company.com"
                      className={cn(
                        inputBaseClass,
                        "pr-3.5 pl-10",
                        fieldErrors.email ? "border-danger" : "border-slate-300"
                      )}
                    />
                  </div>
                  {fieldErrors.email && (
                    <p id="login-email-error" className="text-xs text-danger">
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-ink"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode("reset")}
                      className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Lock
                      className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      disabled={loading}
                      value={password}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={
                        fieldErrors.password ? "login-password-error" : undefined
                      }
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError("password");
                      }}
                      placeholder="Enter your password"
                      className={cn(
                        inputBaseClass,
                        "pr-11 pl-10",
                        fieldErrors.password
                          ? "border-danger"
                          : "border-slate-300"
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute right-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p id="login-password-error" className="text-xs text-danger">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  loading={loading}
                  disabled={loading || resending}
                  fullWidth
                  size="lg"
                  className="mt-1 min-h-[44px]"
                >
                  {loading ? "Signing in..." : "Sign In"}
                </Button>
              </form>

              <p className="border-t border-border pt-4 text-center text-xs text-ink-secondary">
                New to AuditTrail?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("signup")}
                  className="font-semibold text-accent hover:underline cursor-pointer"
                >
                  Create an account
                </button>
              </p>
            </section>
          )}

          {/* Panel 2: Safe Public Sign-Up */}
          {mode === "signup" && (
            <section
              id="auth-panel-signup"
              role="tabpanel"
              aria-labelledby="auth-tab-signup"
              className="flex flex-col gap-5"
            >
              {signUpConfirmation ? (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] p-4">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-verified"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <h1 className="font-headline text-lg font-bold text-ink">
                        {signUpConfirmation.title}
                      </h1>
                      <p className="text-sm leading-relaxed text-ink">
                        {signUpConfirmation.message}
                      </p>
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed text-ink-secondary">
                    {signUpConfirmation.detail}
                  </p>

                  {resendFeedback && (
                    <Alert tone={resendFeedback.tone}>
                      {resendFeedback.message}
                    </Alert>
                  )}

                  <div className="flex flex-col gap-2.5 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      fullWidth
                      size="lg"
                      loading={resending}
                      disabled={loading || resending || resendCooldown > 0}
                      onClick={handleResendVerification}
                      className="min-h-[44px]"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      {resendCooldown > 0
                        ? `Resend available in ${resendCooldown}s`
                        : "Resend verification email"}
                    </Button>
                    <Button
                      type="button"
                      fullWidth
                      size="lg"
                      onClick={() => switchMode("login")}
                      className="min-h-[44px]"
                    >
                      Go to Sign In
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
                      Create your account
                    </h1>
                    <p className="text-sm text-ink-secondary">
                      Verify your email to activate your AuditTrail account.
                    </p>
                  </div>

                  <form
                    onSubmit={handleSignUp}
                    className="flex flex-col gap-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="signup-name"
                        className="block text-xs font-semibold text-ink"
                      >
                        Full Name
                      </label>
                      <div className="relative flex items-center">
                        <UserIcon
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="signup-name"
                          name="fullName"
                          type="text"
                          autoComplete="name"
                          required
                          disabled={loading}
                          value={fullName}
                          aria-invalid={Boolean(fieldErrors.fullName)}
                          aria-describedby={
                            fieldErrors.fullName ? "signup-name-error" : undefined
                          }
                          onChange={(e) => {
                            setFullName(e.target.value);
                            clearFieldError("fullName");
                          }}
                          placeholder="e.g. Alex Rivera"
                          className={cn(
                            inputBaseClass,
                            "pr-3.5 pl-10",
                            fieldErrors.fullName
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                      </div>
                      {fieldErrors.fullName && (
                        <p id="signup-name-error" className="text-xs text-danger">
                          {fieldErrors.fullName}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="signup-email"
                        className="block text-xs font-semibold text-ink"
                      >
                        Work Email
                      </label>
                      <div className="relative flex items-center">
                        <Mail
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="signup-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          required
                          disabled={loading}
                          value={email}
                          aria-invalid={Boolean(fieldErrors.email)}
                          aria-describedby={
                            fieldErrors.email ? "signup-email-error" : undefined
                          }
                          onChange={(e) => {
                            setEmail(e.target.value);
                            clearFieldError("email");
                          }}
                          placeholder="name@company.com"
                          className={cn(
                            inputBaseClass,
                            "pr-3.5 pl-10",
                            fieldErrors.email
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p id="signup-email-error" className="text-xs text-danger">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="signup-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        Password
                      </label>
                      <div className="relative flex items-center">
                        <Lock
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="signup-password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          disabled={loading}
                          value={password}
                          aria-invalid={Boolean(fieldErrors.password)}
                          aria-describedby={
                            fieldErrors.password
                              ? "signup-password-error signup-password-policy"
                              : "signup-password-policy"
                          }
                          onChange={(e) => {
                            setPassword(e.target.value);
                            clearFieldError("password");
                            if (confirmPassword === e.target.value) {
                              clearFieldError("confirmPassword");
                            }
                          }}
                          placeholder={PASSWORD_EXAMPLE_PLACEHOLDER}
                          className={cn(
                            inputBaseClass,
                            "pr-11 pl-10",
                            fieldErrors.password
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          aria-pressed={showPassword}
                          className="absolute right-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <PasswordPolicyChecklist
                        id="signup-password-policy"
                        password={password}
                        showErrors={Boolean(fieldErrors.password)}
                      />
                      {fieldErrors.password && (
                        <p
                          id="signup-password-error"
                          className="text-xs text-danger"
                        >
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="signup-confirm-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        Confirm Password
                      </label>
                      <div className="relative flex items-center">
                        <Lock
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="signup-confirm-password"
                          name="confirmPassword"
                          type={showConfirmPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          disabled={loading}
                          value={confirmPassword}
                          aria-invalid={Boolean(
                            fieldErrors.confirmPassword ||
                              (confirmPassword.length > 0 &&
                                confirmPassword !== password)
                          )}
                          aria-describedby={
                            fieldErrors.confirmPassword ||
                            (confirmPassword.length > 0 &&
                              confirmPassword !== password)
                              ? "signup-confirm-password-error"
                              : undefined
                          }
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            clearFieldError("confirmPassword");
                          }}
                          placeholder="Re-enter your password"
                          className={cn(
                            inputBaseClass,
                            "pr-11 pl-10",
                            fieldErrors.confirmPassword ||
                              (confirmPassword.length > 0 &&
                                confirmPassword !== password)
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowConfirmPassword((prev) => !prev)
                          }
                          aria-label={
                            showConfirmPassword
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
                          aria-pressed={showConfirmPassword}
                          className="absolute right-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {(fieldErrors.confirmPassword ||
                        (confirmPassword.length > 0 &&
                          confirmPassword !== password)) && (
                        <p
                          id="signup-confirm-password-error"
                          className="text-xs text-danger"
                        >
                          {fieldErrors.confirmPassword ??
                            "Passwords do not match."}
                        </p>
                      )}
                    </div>

                    <div className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas p-3 text-xs leading-relaxed text-ink-secondary">
                      <ShieldCheck
                        className="mt-0.5 h-4 w-4 shrink-0 text-verified"
                        aria-hidden="true"
                      />
                      <p>
                        New accounts stay private until a Project Manager or
                        workspace administrator assigns your email to a project.
                      </p>
                    </div>

                    <Button
                      type="submit"
                      loading={loading}
                      disabled={loading || resending}
                      fullWidth
                      size="lg"
                      className="min-h-[44px]"
                    >
                      {loading ? "Creating account..." : "Create Account"}
                    </Button>
                  </form>

                  <p className="border-t border-border pt-4 text-center text-xs text-ink-secondary">
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className="font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Sign in
                    </button>
                  </p>
                </>
              )}
            </section>
          )}

          {/* Panel 3: Reset Password */}
          {mode === "reset" && (
            <section
              id="auth-panel-reset"
              role="tabpanel"
              aria-labelledby="auth-tab-reset"
              className="flex flex-col gap-5"
            >
              {recoveryCompleted ? (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] p-4">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-verified"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <h1 className="font-headline text-lg font-bold text-ink">
                        Password Updated
                      </h1>
                      <p className="text-sm leading-relaxed text-ink">
                        Your password has been updated. Sign in with your new
                        password to open your workspace.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    fullWidth
                    size="lg"
                    className="min-h-[44px]"
                    onClick={() => {
                      switchMode("login");
                      router.push("/login");
                    }}
                  >
                    Sign In with New Password
                  </Button>
                </div>
              ) : recoverySessionActive ? (
                <>
                  <div className="space-y-2">
                    <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-verified-ink)]">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Verified recovery session</span>
                    </p>
                    <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
                      Set a new password
                    </h1>
                    <p className="text-sm text-ink-secondary">
                      {recoveryEmail ? (
                        <>
                          Choose a strong new password for{" "}
                          <span className="font-medium text-ink">
                            {recoveryEmail}
                          </span>
                          .
                        </>
                      ) : (
                        "Choose a strong new password for your account."
                      )}
                    </p>
                  </div>

                  <form
                    onSubmit={handleRecoveryPasswordUpdate}
                    className="flex flex-col gap-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="recovery-new-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        New Password
                      </label>
                      <div className="relative flex items-center">
                        <Lock
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="recovery-new-password"
                          name="newPassword"
                          type={showNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          disabled={loading}
                          value={newPassword}
                          aria-invalid={Boolean(fieldErrors.newPassword)}
                          aria-describedby={
                            fieldErrors.newPassword
                              ? "recovery-new-password-error recovery-password-policy"
                              : "recovery-password-policy"
                          }
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            clearFieldError("newPassword");
                            if (confirmNewPassword === e.target.value) {
                              clearFieldError("confirmNewPassword");
                            }
                          }}
                          placeholder={PASSWORD_EXAMPLE_PLACEHOLDER}
                          className={cn(
                            inputBaseClass,
                            "pr-11 pl-10",
                            fieldErrors.newPassword
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((prev) => !prev)}
                          aria-label={
                            showNewPassword
                              ? "Hide new password"
                              : "Show new password"
                          }
                          aria-pressed={showNewPassword}
                          className="absolute right-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          {showNewPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <PasswordPolicyChecklist
                        id="recovery-password-policy"
                        password={newPassword}
                        showErrors={Boolean(fieldErrors.newPassword)}
                      />
                      {fieldErrors.newPassword && (
                        <p
                          id="recovery-new-password-error"
                          className="text-xs text-danger"
                        >
                          {fieldErrors.newPassword}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="recovery-confirm-password"
                        className="block text-xs font-semibold text-ink"
                      >
                        Confirm New Password
                      </label>
                      <div className="relative flex items-center">
                        <Lock
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="recovery-confirm-password"
                          name="confirmNewPassword"
                          type={showConfirmNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          disabled={loading}
                          value={confirmNewPassword}
                          aria-invalid={Boolean(
                            fieldErrors.confirmNewPassword ||
                              (confirmNewPassword.length > 0 &&
                                confirmNewPassword !== newPassword)
                          )}
                          aria-describedby={
                            fieldErrors.confirmNewPassword ||
                            (confirmNewPassword.length > 0 &&
                              confirmNewPassword !== newPassword)
                              ? "recovery-confirm-password-error"
                              : undefined
                          }
                          onChange={(e) => {
                            setConfirmNewPassword(e.target.value);
                            clearFieldError("confirmNewPassword");
                          }}
                          placeholder="Re-enter your new password"
                          className={cn(
                            inputBaseClass,
                            "pr-11 pl-10",
                            fieldErrors.confirmNewPassword ||
                              (confirmNewPassword.length > 0 &&
                                confirmNewPassword !== newPassword)
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowConfirmNewPassword((prev) => !prev)
                          }
                          aria-label={
                            showConfirmNewPassword
                              ? "Hide confirm new password"
                              : "Show confirm new password"
                          }
                          aria-pressed={showConfirmNewPassword}
                          className="absolute right-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
                        >
                          {showConfirmNewPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {(fieldErrors.confirmNewPassword ||
                        (confirmNewPassword.length > 0 &&
                          confirmNewPassword !== newPassword)) && (
                        <p
                          id="recovery-confirm-password-error"
                          className="text-xs text-danger"
                        >
                          {fieldErrors.confirmNewPassword ??
                            "Passwords do not match."}
                        </p>
                      )}
                    </div>

                    <Button
                      type="submit"
                      loading={loading}
                      disabled={loading || resending}
                      fullWidth
                      size="lg"
                      className="min-h-[44px]"
                    >
                      {loading ? "Updating password..." : "Update Password"}
                    </Button>
                  </form>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <h1 className="font-headline text-2xl font-bold tracking-tight text-ink">
                      Reset your password
                    </h1>
                    <p className="text-sm text-ink-secondary">
                      Enter your work email and we&apos;ll send a reset link if
                      an account exists.
                    </p>
                  </div>

                  <form
                    onSubmit={handleReset}
                    className="flex flex-col gap-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="reset-email"
                        className="block text-xs font-semibold text-ink"
                      >
                        Registered Email
                      </label>
                      <div className="relative flex items-center">
                        <Mail
                          className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
                          aria-hidden="true"
                        />
                        <input
                          id="reset-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          required
                          disabled={loading}
                          value={email}
                          aria-invalid={Boolean(fieldErrors.email)}
                          aria-describedby={
                            fieldErrors.email ? "reset-email-error" : undefined
                          }
                          onChange={(e) => {
                            setEmail(e.target.value);
                            clearFieldError("email");
                          }}
                          placeholder="name@company.com"
                          className={cn(
                            inputBaseClass,
                            "pr-3.5 pl-10",
                            fieldErrors.email
                              ? "border-danger"
                              : "border-slate-300"
                          )}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p id="reset-email-error" className="text-xs text-danger">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    <Button
                      type="submit"
                      loading={loading}
                      disabled={loading || resending}
                      fullWidth
                      size="lg"
                      className="min-h-[44px]"
                    >
                      {loading ? "Sending reset link..." : "Send Reset Link"}
                    </Button>
                  </form>

                  <p className="border-t border-border pt-4 text-center text-xs text-ink-secondary">
                    Remembered your password?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className="font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Back to Sign In
                    </button>
                  </p>
                </>
              )}
            </section>
          )}
        </div>

        {/* Compact mobile-only footer note */}
        <p className="mt-5 max-w-[448px] text-center text-xs leading-relaxed text-ink-muted lg:hidden">
          Evidence checks assist review; Managers make final decisions.
        </p>
      </main>
    </div>
  );
}
