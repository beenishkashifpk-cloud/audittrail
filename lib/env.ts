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
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  AI_EVIDENCE_ENABLED?: string;
  AI_MODEL_ID?: string;
  AI_DAILY_CALL_LIMIT?: string;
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

const PUBLIC_ENV_PLACEHOLDERS = [
  "your-project-ref.supabase.co",
  "your-supabase-anon-key",
  "ci-placeholder.supabase.co",
  "ci-placeholder-anon-key",
];

function isConfiguredNonPlaceholder(value: string | undefined): boolean {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  return !PUBLIC_ENV_PLACEHOLDERS.some((marker) => trimmed.includes(marker));
}

export function isSupabasePublicEnvConfigured(): boolean {
  return (
    isConfiguredNonPlaceholder(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    isConfiguredNonPlaceholder(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
}

export function getHealthReadinessFlags() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  const resendKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() ?? "";

  return {
    supabaseConfigured: isSupabasePublicEnvConfigured(),
    serviceRoleConfigured:
      Boolean(serviceKey) &&
      serviceKey !== "your-supabase-service-role-key" &&
      !serviceKey.includes("placeholder"),
    appUrlConfigured:
      Boolean(appUrl) &&
      !appUrl.includes("localhost") &&
      !appUrl.includes("127.0.0.1"),
    resendConfigured:
      Boolean(resendKey) && !resendKey.startsWith("re_placeholder"),
    aiConfigured: Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
        process.env.CLOUDFLARE_API_TOKEN?.trim()
    ),
    aiEnabled: process.env.AI_EVIDENCE_ENABLED?.trim() === "true",
  };
}

export function isAiEvidenceFeatureActive(): boolean {
  const flags = getHealthReadinessFlags();
  return flags.aiConfigured && flags.aiEnabled;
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
    CLOUDFLARE_ACCOUNT_ID:
      process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || undefined,
    CLOUDFLARE_API_TOKEN:
      process.env.CLOUDFLARE_API_TOKEN?.trim() || undefined,
    AI_EVIDENCE_ENABLED: process.env.AI_EVIDENCE_ENABLED?.trim() || undefined,
    AI_MODEL_ID: process.env.AI_MODEL_ID?.trim() || undefined,
    AI_DAILY_CALL_LIMIT: process.env.AI_DAILY_CALL_LIMIT?.trim() || undefined,
  };
}
