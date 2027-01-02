import { afterEach, describe, expect, it } from "vitest";
import {
  getHealthReadinessFlags,
  getPublicEnv,
  getServerEnv,
  isSupabasePublicEnvConfigured,
} from "@/lib/env";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("Environment validation", () => {
  it("throws a clear error when required public env vars are missing", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(() => getPublicEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("throws a clear error when SUPABASE_SERVICE_ROLE_KEY is missing on server", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => getServerEnv()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("returns validated server config with Open-Meteo defaults when configured", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret";
    const env = getServerEnv();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://demo.supabase.co");
    expect(env.OPEN_METEO_ARCHIVE_URL).toContain("open-meteo.com");
    expect(env.OPEN_METEO_FORECAST_URL).toContain("open-meteo.com");
  });

  it("treats CI/example placeholder values as unconfigured in health readiness flags", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ci-placeholder.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "ci-placeholder-anon-key";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    expect(isSupabasePublicEnvConfigured()).toBe(false);
    expect(getHealthReadinessFlags()).toEqual({
      supabaseConfigured: false,
      serviceRoleConfigured: false,
      appUrlConfigured: false,
      resendConfigured: false,
      aiConfigured: false,
      aiEnabled: false,
    });

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://realproject.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "real-anon-key";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "real-service-key";
    process.env.NEXT_PUBLIC_APP_URL = "https://audittrail-one.vercel.app";

    expect(getHealthReadinessFlags()).toEqual({
      supabaseConfigured: true,
      serviceRoleConfigured: true,
      appUrlConfigured: true,
      resendConfigured: false,
      aiConfigured: false,
      aiEnabled: false,
    });
  });
});
