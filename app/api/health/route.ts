import { NextResponse } from "next/server";
import { getHealthReadinessFlags } from "@/lib/env";

export async function GET() {
  const readiness = getHealthReadinessFlags();

  return NextResponse.json(
    {
      ok: true,
      service: "audittrail",
      ...readiness,
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
