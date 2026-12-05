export interface PublicEnv {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string;
  NEXT_PUBLIC_APP_URL: string;
}

export interface ServerEnv extends PublicEnv {
  SUPABASE_SERVICE_ROLE_KEY: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
  EMAIL_DEMO_OVERRIDE_TO?: string;
  OPEN_METEO_ARCHIVE_URL: string;
  OPEN_METEO_FORECAST_URL: string;
}

function readRequired(name: string, value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(
      `Missing required environment variable "${name}". Copy .env.example to .env.local and provide a valid value.`
    );
  }
  return trimmed;
}

export function getPublicEnv(): PublicEnv {
  return {
    NEXT_PUBLIC_SUPABASE_URL: readRequired(
      "NEXT_PUBLIC_SUPABASE_URL",
      process.env.NEXT_PUBLIC_SUPABASE_URL
    ),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: readRequired(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    NEXT_PUBLIC_APP_URL:
      process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
  };
}

export function isSupabasePublicEnvConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() must never be called in browser code.");
  }

  const pub = getPublicEnv();
  return {
    ...pub,
    SUPABASE_SERVICE_ROLE_KEY: readRequired(
      "SUPABASE_SERVICE_ROLE_KEY",
      process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
    RESEND_API_KEY: process.env.RESEND_API_KEY?.trim() || undefined,
    EMAIL_FROM:
      process.env.EMAIL_FROM?.trim() || "AuditTrail <onboarding@resend.dev>",
    EMAIL_DEMO_OVERRIDE_TO:
      process.env.EMAIL_DEMO_OVERRIDE_TO?.trim() || undefined,
    OPEN_METEO_ARCHIVE_URL:
      process.env.OPEN_METEO_ARCHIVE_URL?.trim() ||
      "https://archive-api.open-meteo.com/v1/archive",
    OPEN_METEO_FORECAST_URL:
      process.env.OPEN_METEO_FORECAST_URL?.trim() ||
      "https://api.open-meteo.com/v1/forecast",
  };
}
