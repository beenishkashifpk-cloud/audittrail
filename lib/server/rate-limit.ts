import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  windowSeconds: number;
}

/**
 * Lightweight PostgreSQL sliding-window rate limiter.
 * Works reliably across Vercel Serverless invocations with zero extra external providers.
 */
export async function checkRateLimit(params: {
  actorKey: string;
  endpoint: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { actorKey, endpoint, limit, windowSeconds } = params;
  const admin = createAdminSupabaseClient();
  const cutoffIso = new Date(Date.now() - windowSeconds * 1000).toISOString();

  const { count, error: countError } = await admin
    .from("api_rate_limits")
    .select("*", { count: "exact", head: true })
    .eq("actor_key", actorKey)
    .eq("endpoint", endpoint)
    .gte("created_at", cutoffIso);

  if (countError) {
    // Fail open only with warning log to avoid breaking legitimate traffic on transient DB hiccup
    console.warn("[rate-limit] count check failed:", countError.message);
    return { allowed: true, remaining: limit, limit, windowSeconds };
  }

  const used = count ?? 0;
  if (used >= limit) {
    return { allowed: false, remaining: 0, limit, windowSeconds };
  }

  await admin.from("api_rate_limits").insert({
    actor_key: actorKey,
    endpoint,
  });

  return {
    allowed: true,
    remaining: Math.max(0, limit - used - 1),
    limit,
    windowSeconds,
  };
}
