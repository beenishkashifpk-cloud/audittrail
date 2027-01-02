import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { AuthPortal } from "@/components/auth/auth-portal";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Sign In Page Redesign — Controls, Effects, Accessibility & Auth Integrity", () => {
  it("renders accessible Sign In controls, 44x44 password toggle, idle CTA state, and fallback alert without breaking layout", () => {
    const html = renderToStaticMarkup(
      React.createElement(AuthPortal, {
        initialMode: "login",
        supabaseConfigured: true,
      })
    );

    expect(html).toContain("auth-theme");
    expect(html).toContain("Welcome Back");
    expect(html).toContain('id="login-email"');
    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('id="login-password"');
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="current-password"');

    // Password toggle must be an explicit non-submit button with >= 44x44 tap size
    expect(html).toContain("auth-password-toggle");
    expect(html).toContain("min-h-[44px] min-w-[44px]");
    expect(html).toContain('aria-label="Show password"');
    expect(html).toContain('aria-pressed="false"');

    // Main Sign In button renders idle state with scoped bevel/beam/shimmer classes
    expect(html).toContain('type="submit"');
    expect(html).toContain('data-auth-state="idle"');
    expect(html).toContain("auth-btn-primary");
    expect(html).toContain("auth-btn-beam");
    expect(html).toContain("auth-btn-shimmer");
    expect(html).toContain("auth-back-btn");
    expect(html).toContain("auth-arrow-back");
    expect(html).toContain("Forgot password?");
    expect(html).toContain("Create an account");

    const disabledEnvHtml = renderToStaticMarkup(
      React.createElement(AuthPortal, {
        initialMode: "login",
        supabaseConfigured: false,
      })
    );
    expect(disabledEnvHtml).toContain("Sign-In Temporarily Unavailable");
  });

  it("sets real loginSuccess state only after Supabase verification and blocks duplicate submits, fake timers, and magnetic cursor jitter", () => {
    const portalSource = readRepoFile("components/auth/auth-portal.tsx");

    expect(portalSource).toContain("if (loading || resending) return;");
    expect(portalSource).toContain("if (loginSuccess) return;");

    const signInCallIdx = portalSource.indexOf("supabase.auth.signInWithPassword(");
    const errorGuardIdx = portalSource.indexOf("if (signInError)", signInCallIdx);
    const successSetIdx = portalSource.indexOf("setLoginSuccess(true)", errorGuardIdx);
    const assignIdx = portalSource.indexOf(
      "window.location.assign(destination)",
      successSetIdx
    );

    expect(signInCallIdx).toBeGreaterThan(-1);
    expect(errorGuardIdx).toBeGreaterThan(signInCallIdx);
    expect(successSetIdx).toBeGreaterThan(errorGuardIdx);
    expect(assignIdx).toBeGreaterThan(successSetIdx);

    // No fake timers / localStorage password persistence / magnetic cursor controls
    expect(portalSource).not.toContain("localStorage");
    expect(portalSource).not.toContain("MagneticControl");
    expect(portalSource).not.toContain("setTimeout");
    expect(portalSource).not.toContain("console.log");
  });

  it("scopes Sign In button, beam, shimmer, emerald morph, glass, and reduced-motion styles cleanly under .auth-theme", () => {
    const authCss = readRepoFile("components/auth/auth-theme.css");
    const globalsCss = readRepoFile("app/globals.css");
    const uiButton = readRepoFile("components/ui/button.tsx");

    expect(authCss).toContain("@property --at-beam-angle");
    expect(authCss).toContain("@keyframes at-beam-spin");
    expect(authCss).toContain('.auth-theme .auth-btn-beam[data-auth-state="idle"]::before');
    expect(authCss).toContain('.auth-theme .auth-btn-shimmer[data-auth-state="idle"]::after');
    expect(authCss).toContain('.auth-theme .auth-btn-primary[data-auth-state="success"]');
    expect(authCss).toContain(".auth-theme .auth-back-btn");
    expect(authCss).toContain(".auth-theme .auth-back-btn .auth-arrow-back");
    expect(authCss).toContain(".auth-theme .auth-btn-glass");
    expect(authCss).toContain(".auth-theme .auth-password-toggle");
    expect(authCss).toContain('.auth-theme input[aria-invalid="true"]:focus');
    expect(authCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(authCss).toContain("animation: none !important");

    // Global Button and global stylesheet must stay free of auth-scoped effects
    expect(uiButton).not.toContain("auth-btn-beam");
    expect(uiButton).not.toContain("auth-btn-shimmer");
    expect(globalsCss).not.toContain("at-beam-spin");
  });
});
