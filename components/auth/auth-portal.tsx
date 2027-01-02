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
  FolderKanban,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  Users,
} from "lucide-react";
import { Alert, BrandLogo, Button } from "@/components/ui";
import { PasswordPolicyChecklist } from "@/components/auth/password-policy-checklist";
import "./auth-theme.css";
import {
  buildSignUpConfirmationFeedback,
  mapAuthError,
  mapCallbackError,
  type AuthMode,
} from "@/lib/domain/auth-feedback";
import { PASSWORD_EXAMPLE_PLACEHOLDER } from "@/lib/domain/password-policy";
import { sanitizeRedirectPath } from "@/lib/domain/routing";
const loadAuthSchemas = () => import("@/lib/domain/schemas");
const loadBrowserSupabase = () =>
  import("@/lib/supabase/client").then((m) => m.createBrowserSupabaseClient());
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
    icon: FolderKanban,
    title: "Project Updates in One Place",
    desc: "Keep site photos, milestone updates, and progress organized by project.",
  },
  {
    icon: Users,
    title: "Stay Connected With Your Team",
    desc: "Give Managers, Workers, and Clients access to the information they need.",
  },
  {
    icon: ClipboardCheck,
    title: "Clear Progress. Better Decisions.",
    desc: "Review submitted work, track approvals, and keep project records organized.",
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
  const [loginSuccess, setLoginSuccess] = React.useState(false);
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
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(false);
        setLoginSuccess(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  React.useEffect(() => {
    if (!supabaseConfigured) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let idleId: number | null = null;

    const attachAuthListener = () => {
      void loadBrowserSupabase().then((supabase) => {
        if (!active) return;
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
        unsubscribe = () => subscription.unsubscribe();
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function" && mode !== "reset") {
      idleId = win.requestIdleCallback(attachAuthListener, { timeout: 1200 });
    } else {
      attachAuthListener();
    }

    return () => {
      active = false;
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      unsubscribe?.();
    };
  }, [supabaseConfigured, mode]);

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
    setLoginSuccess(false);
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
    if (loginSuccess) return;

    setLoginSuccess(false);
    setFeedback(null);
    setResendFeedback(null);
    setShowResendVerification(false);
    setFieldErrors({});

    const { loginSchema } = await loadAuthSchemas();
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
    let navigating = false;
    try {
      const supabase = await loadBrowserSupabase();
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
        const meRes = await fetch("/api/auth/me", { cache: "no-store" });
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

      // Single full navigation guarantees fresh session cookies and zero stale
      // cross-role router cache without firing a duplicate router.refresh() pass.
      setLoginSuccess(true);
      setLoading(false);
      navigating = true;
      window.location.assign(destination);
    } catch {
      const mapped = mapAuthError({ message: "failed to fetch" }, "login");
      setFeedback({
        tone: "danger",
        title: mapped.title,
        message: mapped.message,
      });
    } finally {
      if (!navigating) {
        setLoading(false);
      }
    }
  }

  async function handleSignUp(event: React.FormEvent) {
    event.preventDefault();
    if (loading || resending) return;

    setFeedback(null);
    setResendFeedback(null);
    setShowResendVerification(false);
    setFieldErrors({});

    const { signUpWithConfirmSchema } = await loadAuthSchemas();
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
      const supabase = await loadBrowserSupabase();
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

    const { resetRequestSchema } = await loadAuthSchemas();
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
      const supabase = await loadBrowserSupabase();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        parsed.data.email,
        {
          // Use the exact registered /auth/callback URL (no query string) so GoTrue never falls
          // back to the Site URL when allow-lists omit wildcards. @supabase/auth-js records
          // redirectType='recovery' inside the PKCE verifier cookie for /auth/callback to read.
          redirectTo: `${window.location.origin}/auth/callback`,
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
        message:
          "If an account exists for this email, a password reset link will arrive shortly. Please check your inbox and spam folder.",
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

    const { updatePasswordSchema } = await loadAuthSchemas();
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
      const supabase = await loadBrowserSupabase();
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
    "h-11 w-full rounded-lg border bg-white text-sm text-[#102A43] placeholder:text-[#52606D] transition-colors hover:border-[#9FB3C8] disabled:cursor-not-allowed disabled:bg-[#F5F7FA] disabled:text-[#52606D]";

  const signUpConfirmation = signUpPendingEmail
    ? buildSignUpConfirmationFeedback(signUpPendingEmail)
    : null;

  return (
    <div className="auth-theme flex min-h-screen flex-col md:grid md:grid-cols-12">
      {/* Compact mobile brand bar (below tablet md breakpoint) */}
      <header className="flex items-center justify-between border-b border-white/10 bg-[#102A43] px-4 py-3 text-white sm:px-6 md:hidden">
        <Link href="/" aria-label="AuditTrail Home">
          <BrandLogo size="sm" tone="dark" />
        </Link>
        <Link
          href="/"
          className="auth-back-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white"
        >
          <ArrowLeft className="auth-arrow-back h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* Tablet & Desktop Left Brand & Information Panel */}
      <aside className="auth-navy-panel relative hidden overflow-hidden p-7 md:col-span-5 md:flex md:flex-col md:justify-between lg:p-10 xl:p-12">
        <div className="relative z-10 flex items-center justify-between gap-3">
          <Link href="/" aria-label="AuditTrail Home">
            <BrandLogo size="md" tone="dark" />
          </Link>
          <Link
            href="/"
            className="auth-back-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap text-white"
          >
            <ArrowLeft className="auth-arrow-back h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </div>

        <div className="relative z-10 my-8 max-w-md space-y-6">
          <p className="text-xs font-bold tracking-wider text-[#F4B740] uppercase">
            Project Management for Construction &amp; Solar Teams
          </p>

          <div className="space-y-3">
            <h2 className="font-headline text-2xl leading-[1.14] font-bold tracking-tight text-white lg:text-4xl lg:leading-[1.1]">
              Keep Every Project{" "}
              <span className="text-[#F4B740]">on Track.</span>
            </h2>
            <p className="text-sm leading-relaxed text-white/90 lg:text-[15px]">
              Manage project milestones, share site updates, review completed
              work, and keep everyone informed — all in one place.
            </p>
          </div>

          <ul className="space-y-4 border-t border-white/15 pt-6">
            {trustHighlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="auth-feature-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[#F4B740]">
                      {item.title}
                    </p>
                    <p className="text-xs leading-relaxed text-white/90 lg:text-[13px]">
                      {item.desc}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative z-10 max-w-md border-t border-white/15 pt-4 text-xs font-medium text-white/90">
          Your projects. Your progress. One clear view.
        </p>
      </aside>

      {/* Right Authentication Form Column */}
      <main className="auth-form-stage flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 md:col-span-7 md:px-8 md:py-10 lg:px-12 lg:py-12">
        <div className="auth-card w-full max-w-[460px] rounded-2xl p-5 sm:p-8">
          {/* Equal-width 3-column mode tablist */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-6 grid grid-cols-3 gap-1 rounded-xl border border-[#D9E2EC] bg-[#F5F7FA] p-1"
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
                    "auth-tab-btn flex min-h-[44px] cursor-pointer items-center justify-center rounded-lg px-1.5 py-2 text-center text-xs leading-tight font-semibold transition-colors sm:min-h-[40px] sm:px-2 sm:text-[13px] sm:whitespace-nowrap",
                    active
                      ? "bg-[#102A43] text-white shadow-xs"
                      : "text-[#334E68] hover:bg-white/80 hover:text-[#102A43]"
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
                    disabled={loading || loginSuccess || resending || resendCooldown > 0}
                    onClick={handleResendVerification}
                    className="auth-btn-glass min-h-[38px]"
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
              <div className="space-y-1.5">
                <h1 className="font-headline text-2xl font-bold tracking-tight text-[#102A43] sm:text-[26px]">
                  Welcome Back
                </h1>
                <p className="text-sm leading-relaxed text-[#334E68]">
                  Sign in to access your AuditTrail workspace and stay up to
                  date with your projects.
                </p>
              </div>

              <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className="block text-sm font-semibold text-[#102A43]"
                  >
                    Work Email
                  </label>
                  <div className="relative flex items-center">
                    <Mail
                      className="pointer-events-none absolute left-3 h-4 w-4 text-[#52606D]"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      disabled={loading || loginSuccess}
                      value={email}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={
                        fieldErrors.email ? "login-email-error" : undefined
                      }
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError("email");
                      }}
                      placeholder="Enter your work email"
                      className={cn(
                        inputBaseClass,
                        "pr-3.5 pl-10",
                        fieldErrors.email ? "border-danger" : "border-[#CBD5E1]"
                      )}
                    />
                  </div>
                  {fieldErrors.email && (
                    <p
                      id="login-email-error"
                      role="alert"
                      className="text-xs font-medium text-danger"
                    >
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-semibold text-[#102A43]"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode("reset")}
                      className="auth-link-teal inline-flex min-h-[32px] cursor-pointer items-center rounded-md px-1.5 text-xs font-semibold hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Lock
                      className="pointer-events-none absolute left-3 h-4 w-4 text-[#52606D]"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      disabled={loading || loginSuccess}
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
                        "pr-12 pl-10",
                        fieldErrors.password
                          ? "border-danger"
                          : "border-[#CBD5E1]"
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      disabled={loginSuccess}
                      className="auth-password-toggle absolute right-0 inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-md text-[#334E68] hover:text-[#102A43] disabled:opacity-50"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p
                      id="login-password-error"
                      role="alert"
                      className="text-xs font-medium text-danger"
                    >
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  loading={loading}
                  disabled={loading || loginSuccess || resending}
                  fullWidth
                  size="lg"
                  data-auth-state={
                    loginSuccess ? "success" : loading ? "loading" : "idle"
                  }
                  className="auth-btn-primary auth-btn-beam auth-btn-shimmer mt-1 min-h-[48px]"
                >
                  {loginSuccess ? (
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Signed in</span>
                    </span>
                  ) : (
                    <span>{loading ? "Signing in..." : "Sign In"}</span>
                  )}
                </Button>
              </form>

              <div className="space-y-3 border-t border-[#E6EDF4] pt-4 text-center">
                <p className="text-sm text-[#334E68]">
                  New to AuditTrail?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="auth-link-teal inline-flex min-h-[32px] cursor-pointer items-center rounded-md px-1 font-semibold hover:underline"
                  >
                    Create an account
                  </button>
                </p>
                <p className="inline-flex items-center justify-center gap-1.5 text-xs text-[#52606D]">
                  <ShieldCheck
                    className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <span>Secure access to your assigned projects and workspace.</span>
                </p>
              </div>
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
                      className="auth-btn-primary min-h-[46px]"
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
                      className="auth-btn-primary min-h-[46px]"
                    >
                      {loading ? "Creating account..." : "Create Account"}
                    </Button>
                  </form>

                  <p className="border-t border-[#E6EDF4] pt-4 text-center text-xs text-[#334E68]">
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className="auth-link-teal cursor-pointer font-semibold hover:underline"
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
                    className="auth-btn-primary min-h-[46px]"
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
                    <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-verified-border)] bg-[var(--status-verified-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-verified-ink)]">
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
                      className="auth-btn-primary min-h-[46px]"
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
                      className="auth-btn-primary min-h-[46px]"
                    >
                      {loading ? "Sending reset link..." : "Send Reset Link"}
                    </Button>
                  </form>

                  <p className="border-t border-[#E6EDF4] pt-4 text-center text-xs text-[#334E68]">
                    Remembered your password?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className="auth-link-teal cursor-pointer font-semibold hover:underline"
                    >
                      Back to Sign In
                    </button>
                  </p>
                </>
              )}
            </section>
          )}
        </div>

        {/* Compact mobile brand & feature summary (keeps Sign In prominent at top) */}
        <section
          aria-label="About AuditTrail"
          className="auth-navy-panel mt-6 w-full max-w-[460px] rounded-2xl p-5 md:hidden"
        >
          <p className="text-xs font-bold tracking-wider text-[#F4B740] uppercase">
            Project Management for Construction &amp; Solar Teams
          </p>
          <h2 className="mt-2 font-headline text-xl leading-snug font-bold tracking-tight text-white">
            Keep Every Project{" "}
            <span className="text-[#F4B740]">on Track.</span>
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-white/90">
            Manage project milestones, share site updates, review completed
            work, and keep everyone informed — all in one place.
          </p>

          <ul className="mt-4 space-y-3 border-t border-white/15 pt-4">
            {trustHighlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-2.5">
                  <span className="auth-feature-icon mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#F4B740]">
                      {item.title}
                    </p>
                    <p className="text-xs leading-relaxed text-white/90">
                      {item.desc}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="mt-4 border-t border-white/15 pt-3 text-xs font-medium text-white/90">
            Your projects. Your progress. One clear view.
          </p>
        </section>
      </main>
    </div>
  );
}
