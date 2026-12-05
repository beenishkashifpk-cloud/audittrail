import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";

let adminClient: SupabaseClient | null = null;

/**
 * Strictly server-only Supabase Service Role client.
 * ONLY call after explicit server-side session authentication and authorization checks.
 * Never import in client components or expose keys to browser bundles.
 */
export function createAdminSupabaseClient(): SupabaseClient {
  if (!adminClient) {
    const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } =
      getServerEnv();
    adminClient = createClient(
      NEXT_PUBLIC_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return adminClient;
}
