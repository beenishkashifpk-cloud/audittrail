import { NextResponse } from "next/server";
import { isSupabasePublicEnvConfigured } from "@/lib/env";

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: "audittrail",
      supabaseConfigured: isSupabasePublicEnvConfigured(),
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
