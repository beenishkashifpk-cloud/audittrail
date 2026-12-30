import "server-only";

import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface RateLimitResult {
  allowed: boolean;
  unavailable?: boolean;
  remaining: number;
  limit: number;
  windowSeconds: number;
}

/**
 * Lightweight PostgreSQL sliding-window rate limiter.
 * Works reliably across Vercel Serverless invocations with zero extra external providers.
 * Sensitive callers should pass `failClosed: true` so outages return HTTP 503 instead of bypassing limits.
 */
export async function checkRateLimit(params: {
  actorKey: string;
  endpoint: string;
  limit: number;
  windowSeconds: number;
  failClosed?: boolean;
}): Promise<RateLimitResult> {
  const { actorKey, endpoint, limit, windowSeconds, failClosed = false } = params;
  try {
    const admin = createAdminSupabaseClient();
    const cutoffIso = new Date(Date.now() - windowSeconds * 1000).toISOString();

    const { count, error: countError } = await admin
      .from("api_rate_limits")
      .select("*", { count: "exact", head: true })
      .eq("actor_key", actorKey)
      .eq("endpoint", endpoint)
      .gte("created_at", cutoffIso);

    if (countError) {
      console.warn("[rate-limit] count check failed:", countError.message);
      if (failClosed) {
        return { allowed: false, unavailable: true, remaining: 0, limit, windowSeconds };
      }
      return { allowed: true, remaining: limit, limit, windowSeconds };
    }

    const used = count ?? 0;
    if (used >= limit) {
      return { allowed: false, remaining: 0, limit, windowSeconds };
    }

    const { error: insertError } = await admin.from("api_rate_limits").insert({
      actor_key: actorKey,
      endpoint,
    });

    if (insertError) {
      console.warn("[rate-limit] insert failed:", insertError.message);
      if (failClosed) {
        return { allowed: false, unavailable: true, remaining: 0, limit, windowSeconds };
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - used - 1),
      limit,
      windowSeconds,
    };
  } catch (err) {
    console.warn(
      "[rate-limit] unexpected error:",
      err instanceof Error ? err.message : "unknown"
    );
    if (failClosed) {
      return { allowed: false, unavailable: true, remaining: 0, limit, windowSeconds };
    }
    return { allowed: true, remaining: limit, limit, windowSeconds };
  }
}
