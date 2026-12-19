"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
  User as UserIcon,
} from "lucide-react";
import { Alert, Badge, BrandLogo, Button } from "@/components/ui";
import { sanitizeRedirectPath } from "@/lib/domain/routing";
import { loginSchema, signUpSchema } from "@/lib/domain/schemas";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";

type AuthMode = "login" | "signup" | "reset";

export interface AuthPortalProps {
  initialMode?: AuthMode;
  supabaseConfigured: boolean;
}

export function AuthPortal({
  initialMode = "login",
  supabaseConfigured,
}: AuthPortalProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = React.useState<AuthMode>(initialMode);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(() =>
    searchParams.get("error") === "auth_callback_failed"
      ? "Email confirmation link expired or is invalid. Please try again."
      : null
  );
  const [notice, setNotice] = React.useState<string | null>(null);

  const nextParam = searchParams.get("next");

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your email and password.");
      return;
    }

    if (!supabaseConfigured) {
      setError(
        "Supabase environment variables are not configured yet. Copy .env.example to .env.local and add your Supabase project URL and anon key."
      );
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
        setError(signInError.message);
        return;
      }

      // Resolve workspace route strictly from server-verified project memberships
      let destination = sanitizeRedirectPath(nextParam, "/manager");
      if (!nextParam) {
        const meRes = await fetch("/api/auth/me");
        if (meRes.ok) {
          const meJson = await meRes.json();
          if (meJson?.ok && meJson.data?.defaultWorkspace) {
            destination = sanitizeRedirectPath(meJson.data.defaultWorkspace, "/manager");
          }
        }
      }

      router.push(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in right now.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignUp(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const parsed = signUpSchema.safeParse({ fullName, email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please complete all fields.");
      return;
    }

    if (!supabaseConfigured) {
      setError(
        "Supabase environment variables are not configured yet. Copy .env.example to .env.local and add your Supabase credentials."
      );
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/manager`;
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
        setError(signUpError.message);
        return;
      }

      if (data.session) {
        router.push("/manager");
        router.refresh();
        return;
      }

      setNotice(
        "Account created. Check your inbox for the verification link, then sign in. Your account starts isolated until you create a project or are assigned by a Manager."
      );
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create account.");
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter your registered work email address.");
      return;
    }

    if (!supabaseConfigured) {
      setError("Supabase environment variables are not configured.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/settings?recovery=1")}`,
        }
      );

      if (resetError) {
        setError(resetError.message);
        return;
      }

      setNotice(
        "If an account exists for that email, a password reset link has been sent."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send reset email.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:grid lg:grid-cols-12">
      {/* Compact mobile brand bar so sign-in form stays immediately above the fold on <lg screens */}
      <div className="flex items-center justify-between bg-navy px-6 py-4 text-on-navy lg:hidden">
        <Link href="/">
          <BrandLogo size="sm" tone="dark" />
        </Link>
        <Link
          href="/"
          className="text-xs font-medium text-on-navy-surface transition-colors hover:text-on-navy"
        >
          Back to site
        </Link>
      </div>

      {/* Left Deep Navy Trust Anchor (Stitch v2) */}
      <aside className="order-2 flex flex-col justify-between gap-8 bg-navy p-8 text-on-navy lg:order-1 lg:col-span-5 lg:p-12">
        <div className="hidden items-center justify-between lg:flex">
          <Link href="/">
            <BrandLogo size="md" tone="dark" />
          </Link>
          <Link
            href="/"
            className="text-xs font-medium text-on-navy-surface hover:text-on-navy transition-colors"
          >
            Back to site
          </Link>
        </div>

        <div className="flex max-w-md flex-col gap-6">
          <h1 className="font-headline text-3xl font-bold tracking-tight text-on-navy lg:text-4xl lg:leading-[1.2]">
            Role-scoped access for every field and office team.
          </h1>
          <p className="text-base leading-relaxed text-on-navy-surface">
            Sign in to manage sites and milestones, submit geofenced live-camera
            evidence, review verification flags, or monitor authorized client
            progress.
          </p>

          <div className="flex flex-col gap-3 rounded-xl border border-navy-border bg-navy-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-on-navy">
                Verification Architecture
              </span>
              <Badge tone="verified">Server-Enforced</Badge>
            </div>
            <div className="grid grid-cols-3 gap-3 border-t border-navy-border pt-3 text-xs">
              <div>
                <p className="telemetry font-semibold text-on-navy">PostGIS</p>
                <p className="mt-0.5 text-[11px] text-on-navy-surface/80">
                  Geofence radius
                </p>
              </div>
              <div>
                <p className="telemetry font-semibold text-on-navy">SHA + pHash</p>
                <p className="mt-0.5 text-[11px] text-on-navy-surface/80">
                  Reuse signals
                </p>
              </div>
              <div>
                <p className="telemetry font-semibold text-on-navy">FOR UPDATE</p>
                <p className="mt-0.5 text-[11px] text-on-navy-surface/80">
                  Row-locked review
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-on-navy-surface/80">
          Permissions are enforced server-side and via PostgreSQL Row Level
          Security. GPS and hash checks provide structured review signals, never
          automatic fraud verdicts.
        </p>
      </aside>

      {/* Right Auth Form Panel */}
      <main className="order-1 flex flex-1 items-center justify-center p-4 sm:p-6 lg:order-2 lg:col-span-7 lg:p-12">
        <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] sm:p-8">
          {/* 3-Mode Stitch v2 Tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mb-6 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-1 rounded-lg bg-subtle p-1"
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
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchMode(tab.id)}
                  className={cn(
                    "whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold transition-colors duration-120 cursor-pointer sm:px-3",
                    active
                      ? "bg-surface text-ink shadow-xs"
                      : "text-ink-secondary hover:text-ink"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {!supabaseConfigured && (
            <Alert tone="warning" title="Local Setup Needed" className="mb-5">
              Supabase keys are not configured in <code className="telemetry">.env.local</code>.
              Auth requests require a configured Supabase project.
            </Alert>
          )}

          {error && (
            <Alert tone="danger" title="Authentication Error" className="mb-5">
              {error}
            </Alert>
          )}

          {notice && (
            <Alert tone="success" title="Next Step" className="mb-5">
              {notice}
            </Alert>
          )}

          {/* Panel 1: Sign In */}
          {mode === "login" && (
            <section className="flex flex-col gap-5">
              <div>
                <h2 className="font-headline text-[22px] font-semibold text-ink">
                  Sign in to AuditTrail
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Your workspace opens automatically to your authorized project
                  role.
                </p>
              </div>

              <form onSubmit={handleLogin} className="flex flex-col gap-4" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-semibold text-ink">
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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-3.5 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-password" className="block text-xs font-semibold text-ink">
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
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-10 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <Button type="submit" loading={loading} fullWidth size="lg" className="mt-1">
                  Sign In to Workspace
                </Button>
              </form>

              <div className="flex items-start gap-2.5 border-t border-border pt-4 text-xs text-ink-secondary">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <p>
                  Need a new account?{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="font-semibold text-accent hover:underline cursor-pointer"
                  >
                    Create an account
                  </button>{" "}
                  — Managers can then add your email to their projects.
                </p>
              </div>
            </section>
          )}

          {/* Panel 2: Safe Public Sign-Up (NO self-selected privileged roles) */}
          {mode === "signup" && (
            <section className="flex flex-col gap-5">
              <div>
                <h2 className="font-headline text-[22px] font-semibold text-ink">
                  Create your AuditTrail account
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  New accounts start isolated with zero access to existing
                  projects until assigned by a Manager or after creating your own
                  project.
                </p>
              </div>

              <form onSubmit={handleSignUp} className="flex flex-col gap-4" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="signup-name" className="block text-xs font-semibold text-ink">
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
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Rida Hassan"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-3.5 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signup-email" className="block text-xs font-semibold text-ink">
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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-3.5 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="signup-password" className="block text-xs font-semibold text-ink">
                    Password (minimum 8 characters)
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
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-10 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 rounded p-1 text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas p-3 text-xs text-ink-secondary">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-verified"
                    aria-hidden="true"
                  />
                  <p>
                    Project roles (Worker, Client, Manager) cannot be
                    self-assigned on existing organizations. Managers explicitly
                    provision project membership.
                  </p>
                </div>

                <Button type="submit" loading={loading} fullWidth size="lg">
                  Create Account
                </Button>
              </form>
            </section>
          )}

          {/* Panel 3: Password Reset */}
          {mode === "reset" && (
            <section className="flex flex-col gap-5">
              <div>
                <h2 className="font-headline text-[22px] font-semibold text-ink">
                  Reset your password
                </h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  We will send a secure password recovery link to your registered
                  email address.
                </p>
              </div>

              <form onSubmit={handleReset} className="flex flex-col gap-4" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="reset-email" className="block text-xs font-semibold text-ink">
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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full rounded-lg border border-border bg-surface py-2.5 pr-3.5 pl-10 text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                  </div>
                </div>

                <Button type="submit" loading={loading} fullWidth size="lg">
                  Send Reset Link
                </Button>
              </form>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
