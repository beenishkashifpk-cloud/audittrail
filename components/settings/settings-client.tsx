"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, LogOut } from "lucide-react";
import {
  Alert,
  Badge,
  BrandLogo,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { PasswordPolicyChecklist } from "@/components/auth/password-policy-checklist";
import { PASSWORD_EXAMPLE_PLACEHOLDER } from "@/lib/domain/password-policy";
import { updatePasswordSchema } from "@/lib/domain/schemas";
import type { ProjectRole } from "@/lib/domain/types";

const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  manager: "Manager",
  worker: "Worker",
  client: "Client",
};

export interface SettingsClientProps {
  initialFullName: string;
  email: string;
  accountRole?: string;
  memberships: Array<{
    projectId: string;
    projectName: string;
    role: ProjectRole;
  }>;
  projectLoadWarning?: boolean;
  defaultWorkspace: string;
  recoveryMode?: boolean;
  supabaseConfigured?: boolean;
  inManagerShell?: boolean;
}

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  show: boolean;
  onToggleShow: () => void;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

function PasswordField({
  id,
  label,
  value,
  show,
  onToggleShow,
  onChange,
  disabled,
  placeholder,
}: PasswordFieldProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        <span className="ml-1 text-danger" aria-hidden="true">
          *
        </span>
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-h-[44px] rounded-lg border border-border-strong bg-surface py-2.5 pr-11 pl-3.5 text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 hover:border-ink-muted focus:border-accent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
        />
        <button
          type="button"
          onClick={onToggleShow}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-1.5 flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-subtle hover:text-ink"
        >
          {show ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}

export function SettingsClient({
  initialFullName,
  email,
  memberships,
  projectLoadWarning = false,
  defaultWorkspace,
  recoveryMode = false,
  supabaseConfigured = true,
  inManagerShell = false,
}: SettingsClientProps) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState(initialFullName);
  const [saving, setSaving] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [status, setStatus] = React.useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [updatingPassword, setUpdatingPassword] = React.useState(false);
  const [passwordNeedsFreshReset, setPasswordNeedsFreshReset] = React.useState(false);
  const [passwordStatus, setPasswordStatus] = React.useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setStatus({
          tone: "danger",
          message:
            typeof json?.message === "string"
              ? json.message
              : "Unable to update profile right now.",
        });
        return;
      }
      setStatus({ tone: "success", message: "Profile display name updated." });
      router.refresh();
    } catch {
      setStatus({
        tone: "danger",
        message: "Network error while updating your profile. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordSave(e: React.FormEvent) {
    e.preventDefault();
    setPasswordStatus(null);
    setPasswordNeedsFreshReset(false);

    if (!supabaseConfigured) {
      setPasswordStatus({
        tone: "danger",
        message: "Account authentication services are temporarily unavailable.",
      });
      return;
    }

    const parsed = updatePasswordSchema.safeParse({
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setPasswordStatus({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "Check your new password fields.",
      });
      return;
    }

    setUpdatingPassword(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        if (res.status === 401) {
          setPasswordNeedsFreshReset(true);
        }
        setPasswordStatus({
          tone: "danger",
          message: json?.message ?? "Unable to update password right now.",
        });
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      setPasswordStatus({
        tone: "success",
        message: "Password updated cleanly for your account.",
      });
      router.refresh();
    } catch {
      setPasswordStatus({
        tone: "danger",
        message: "Network error while updating your password.",
      });
    } finally {
      setUpdatingPassword(false);
    }
  }

  async function handleSignOut() {
    setStatus(null);
    setSigningOut(true);
    try {
      const res = await fetch("/api/auth/signout", { method: "POST" });
      if (!res.ok) {
        setStatus({
          tone: "danger",
          message: "Unable to sign out right now. Please try again.",
        });
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      setStatus({
        tone: "danger",
        message: "Network error while signing out. Please try again.",
      });
    } finally {
      setSigningOut(false);
    }
  }

  const settingsBody = (
    <div className={inManagerShell ? "space-y-6" : "mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6"}>
      {inManagerShell ? (
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-secondary">
            Manage your display name, password, and assigned project access.
          </p>
        </div>
      ) : (
        <div>
          <h1 className="font-headline text-2xl font-semibold text-ink">
            Profile &amp; Account
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage your display name, password, and assigned project access.
          </p>
        </div>
      )}

      {recoveryMode && (
        <Alert tone="info" title="Complete Password Reset">
          Password recovery verified. Enter and confirm your new password in{" "}
          <a href="#password" className="font-semibold text-accent hover:underline">
            Password &amp; Account
          </a>{" "}
          below to finish securing your account.
        </Alert>
      )}

      {status && <Alert tone={status.tone}>{status.message}</Alert>}

      <div
        className={
          inManagerShell
            ? "grid grid-cols-1 items-start gap-6 xl:grid-cols-2"
            : "space-y-6"
        }
      >
        <Card className={inManagerShell ? "border-[#D9E2EC]" : undefined}>
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>
              Update your name shown on submissions, reviews, and project team lists.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="max-w-md space-y-4">
              <Input
                label="Display Name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
              <Input
                label="Registered Email"
                value={email}
                disabled
                hint="Your sign-in email is verified and locked for account security."
              />
              <Button
                type="submit"
                loading={saving}
                className={
                  inManagerShell ? "manager-btn-navy border-0 text-white" : undefined
                }
              >
                Save Changes
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card id="password" className={inManagerShell ? "border-[#D9E2EC]" : undefined}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
              Password &amp; Account
            </CardTitle>
            <CardDescription>
              Set a new password (8–128 characters) after a reset email or anytime while signed in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSave} className="max-w-md space-y-4">
              {passwordStatus && (
                <Alert tone={passwordStatus.tone}>
                  <p>{passwordStatus.message}</p>
                  {passwordNeedsFreshReset && (
                    <Link
                      href="/reset-password"
                      className="mt-1.5 inline-block text-xs font-semibold text-accent hover:underline"
                    >
                      Request a new reset link
                    </Link>
                  )}
                </Alert>
              )}

              <div className="space-y-1.5">
                <PasswordField
                  id="settings-new-password"
                  label="New Password"
                  value={newPassword}
                  show={showNewPassword}
                  onToggleShow={() => setShowNewPassword((v) => !v)}
                  onChange={setNewPassword}
                  disabled={!supabaseConfigured}
                  placeholder={PASSWORD_EXAMPLE_PLACEHOLDER}
                />
                <PasswordPolicyChecklist
                  id="settings-password-policy"
                  password={newPassword}
                  showErrors={passwordStatus?.tone === "danger"}
                />
              </div>

              <div className="space-y-1.5">
                <PasswordField
                  id="settings-confirm-password"
                  label="Confirm New Password"
                  value={confirmPassword}
                  show={showConfirmPassword}
                  onToggleShow={() => setShowConfirmPassword((v) => !v)}
                  onChange={setConfirmPassword}
                  disabled={!supabaseConfigured}
                  placeholder="Re-enter your new password"
                />
                {confirmPassword.length > 0 &&
                  confirmPassword !== newPassword && (
                    <p className="text-xs text-danger">Passwords do not match.</p>
                  )}
              </div>

              <Button
                type="submit"
                loading={updatingPassword}
                disabled={!supabaseConfigured}
                className={
                  inManagerShell ? "manager-btn-navy border-0 text-white" : undefined
                }
              >
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card className={inManagerShell ? "border-[#D9E2EC]" : undefined}>
        <CardHeader>
          <CardTitle>Your Project Access</CardTitle>
          <CardDescription>
            Access roles apply per project and are assigned by project
            managers.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {projectLoadWarning && (
            <Alert tone="warning" title="Project Names Unavailable">
              We could not load project names right now. Your assigned roles
              are still active — refresh the page in a moment to try again.
            </Alert>
          )}
          {memberships.length === 0 ? (
            <p className="text-sm text-ink-secondary">
              Your account is active and awaiting project assignment. Ask a
              Project Manager or workspace administrator to add your email to
              a project.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {memberships.map((m) => (
                <li
                  key={`${m.projectId}-${m.role}`}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <span className="text-sm font-semibold text-ink">
                    {m.projectName}
                  </span>
                  <Badge
                    tone={
                      m.role === "manager"
                        ? "info"
                        : m.role === "worker"
                        ? "warning"
                        : "verified"
                    }
                  >
                    {PROJECT_ROLE_LABELS[m.role] ?? m.role}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );

  if (inManagerShell) {
    return settingsBody;
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link href={defaultWorkspace}>
            <BrandLogo size="sm" />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href={defaultWorkspace}
              className="text-xs font-semibold text-accent hover:underline"
            >
              Return to Workspace
            </Link>
            <Button
              variant="secondary"
              size="sm"
              loading={signingOut}
              onClick={handleSignOut}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main>{settingsBody}</main>
    </div>
  );
}
