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
import {
  ManagerActionButton,
  useTransientSuccess,
} from "@/components/manager/manager-interactive";
import { WorkerActionButton } from "@/components/worker/worker-interactive";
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
  inWorkerShell?: boolean;
  inClientShell?: boolean;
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
          className="w-full min-h-[44px] rounded-lg border border-border-strong bg-surface py-2.5 pr-12 pl-3.5 text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 hover:border-ink-muted focus:border-accent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted"
        />
        <button
          type="button"
          onClick={onToggleShow}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-0.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-subtle hover:text-ink"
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
  inWorkerShell = false,
  inClientShell = false,
}: SettingsClientProps) {
  const router = useRouter();
  const [fullName, setFullName] = React.useState(initialFullName);
  const [saving, setSaving] = React.useState(false);
  const {
    succeeded: profileSaved,
    markSuccess: markProfileSaved,
    resetSuccess: resetProfileSaved,
  } = useTransientSuccess();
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
  const {
    succeeded: passwordUpdated,
    markSuccess: markPasswordUpdated,
    resetSuccess: resetPasswordUpdated,
  } = useTransientSuccess();
  const [passwordNeedsFreshReset, setPasswordNeedsFreshReset] = React.useState(false);
  const [passwordStatus, setPasswordStatus] = React.useState<{
    tone: "success" | "danger";
    message: string;
  } | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    resetProfileSaved();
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
      markProfileSaved();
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
    resetPasswordUpdated();

    if (!supabaseConfigured) {
      setPasswordStatus({
        tone: "danger",
        message: "Account authentication services are temporarily unavailable.",
      });
      return;
    }

    const { updatePasswordSchema } = await import("@/lib/domain/schemas");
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
      markPasswordUpdated();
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
    <div
      className={
        inManagerShell || inClientShell
          ? "space-y-6"
          : inWorkerShell
          ? "mx-auto max-w-2xl space-y-5"
          : "mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6"
      }
    >
      {inManagerShell ? (
        <div className="manager-context-strip flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <p className="text-sm text-[#334E68]">
            Manage your display name, password, and assigned project access.
          </p>
          {memberships.length > 0 && (
            <span className="telemetry rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#102A43]">
              {memberships.length} assigned {memberships.length === 1 ? "project" : "projects"}
            </span>
          )}
        </div>
      ) : inClientShell ? (
        <div className="client-context-strip flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-[#102A43]">
              Profile &amp; Account
            </h1>
            <p className="mt-0.5 text-sm text-[#334E68]">
              Update your name, change your password, and check your shared projects.
            </p>
          </div>
          {memberships.length > 0 && (
            <span className="telemetry rounded-full border border-[#CBD5E1] bg-white px-3 py-1 text-xs font-semibold text-[#102A43]">
              {memberships.length} {memberships.length === 1 ? "project" : "projects"} shared
            </span>
          )}
        </div>
      ) : inWorkerShell ? null : (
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
            ? "grid grid-cols-1 items-stretch gap-6 xl:grid-cols-2"
            : inClientShell
            ? "grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2"
            : "space-y-6"
        }
      >
        <Card
          className={
            inManagerShell
              ? "manager-section-panel flex h-full flex-col border-t-[3px] border-t-[#102A43]"
              : inClientShell
              ? "client-card flex h-full flex-col border-t-[3px] border-t-[#102A43]"
              : inWorkerShell
              ? "worker-card border-t-[3px] border-t-[#102A43]"
              : undefined
          }
        >
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>
              Your team sees this name.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <form
              onSubmit={handleSave}
              className="flex max-w-md flex-1 flex-col justify-between space-y-4"
            >
              <div className="space-y-4">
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
                  hint="Email can’t be changed."
                  className="disabled:bg-[#F1F5F9] disabled:text-[#334E68] disabled:opacity-100"
                />
              </div>
              <div className="pt-2">
                {inManagerShell ? (
                  <ManagerActionButton
                    type="submit"
                    tone="navy"
                    size="md"
                    shimmer
                    loading={saving}
                    loadingLabel="Saving..."
                    succeeded={profileSaved}
                    successLabel="Changes Saved"
                    className="min-h-[44px]"
                  >
                    Save Changes
                  </ManagerActionButton>
                ) : inWorkerShell ? (
                  <WorkerActionButton
                    type="submit"
                    tone="navy"
                    size="md"
                    shimmer
                    magnetic
                    loading={saving}
                    loadingLabel="Saving..."
                    succeeded={profileSaved}
                    successLabel="Changes Saved"
                    className="min-h-[44px] w-full rounded-xl sm:w-auto"
                  >
                    Save Changes
                  </WorkerActionButton>
                ) : (
                  <Button
                    type="submit"
                    variant="accent"
                    loading={saving}
                    className="min-h-[44px]"
                  >
                    Save Changes
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card
          id="password"
          className={
            inManagerShell
              ? "manager-section-panel flex h-full flex-col border-t-[3px] border-t-[#102A43]"
              : inClientShell
              ? "client-card flex h-full flex-col border-t-[3px] border-t-[#102A43]"
              : inWorkerShell
              ? "worker-card border-t-[3px] border-t-[#102A43]"
              : undefined
          }
        >
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#102A43]" aria-hidden="true" />
              Password &amp; Account
            </CardTitle>
            <CardDescription>
              Change your password.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <form
              onSubmit={handlePasswordSave}
              className="flex max-w-md flex-1 flex-col justify-between space-y-4"
            >
              <div className="space-y-4">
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
                    placeholder="Enter a new password"
                  />
                  {(newPassword.length > 0 || passwordStatus?.tone === "danger") && (
                    <PasswordPolicyChecklist
                      id="settings-password-policy"
                      password={newPassword}
                      showErrors={passwordStatus?.tone === "danger"}
                    />
                  )}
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
                  <p className="text-xs text-[#486581]">
                    Use at least 8 characters with letters, numbers, or a symbol.
                  </p>
                </div>
              </div>

              <div className="pt-2">
                {inManagerShell ? (
                  <ManagerActionButton
                    type="submit"
                    tone="amber"
                    shimmer
                    loading={updatingPassword}
                    loadingLabel="Updating Password..."
                    succeeded={passwordUpdated}
                    successLabel="Password Updated"
                    disabled={!supabaseConfigured}
                    className="min-h-[44px]"
                  >
                    Update Password
                  </ManagerActionButton>
                ) : inWorkerShell ? (
                  <WorkerActionButton
                    type="submit"
                    tone="amber"
                    size="md"
                    shimmer
                    magnetic
                    loading={updatingPassword}
                    loadingLabel="Updating Password..."
                    succeeded={passwordUpdated}
                    successLabel="Password Updated"
                    disabled={!supabaseConfigured}
                    className="min-h-[44px] w-full rounded-xl sm:w-auto"
                  >
                    Update Password
                  </WorkerActionButton>
                ) : (
                  <Button
                    type="submit"
                    variant="accent"
                    loading={updatingPassword}
                    disabled={!supabaseConfigured}
                    className="min-h-[44px]"
                  >
                    Update Password
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card
        className={
          inManagerShell
            ? "manager-section-panel border-t-[3px] border-t-[#0F766E]"
            : inClientShell
            ? "client-card border-t-[3px] border-t-[#0F766E]"
            : inWorkerShell
            ? "worker-card border-t-[3px] border-t-[#0F766E]"
            : undefined
        }
      >
        <CardHeader>
          <CardTitle>Your projects</CardTitle>
          <CardDescription>
            Projects and roles assigned to your account.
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

  if (inManagerShell || inWorkerShell || inClientShell) {
    return settingsBody;
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA]">
      <header className="sticky top-0 z-30 border-b border-[#2C4E6E] bg-[#102A43] text-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href={defaultWorkspace} className="shrink-0">
            <BrandLogo size="sm" tone="dark" />
          </Link>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <Link
              href={defaultWorkspace}
              className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap text-[#F4B740] transition-colors hover:bg-[#1B3A57]"
            >
              Back to Workspace
            </Link>
            <button
              type="button"
              disabled={signingOut}
              aria-busy={signingOut || undefined}
              onClick={handleSignOut}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-[#2C4E6E] bg-[#1B3A57] px-3.5 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#244B6E] cursor-pointer disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
            </button>
          </div>
        </div>
      </header>

      <main>{settingsBody}</main>
    </div>
  );
}
