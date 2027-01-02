import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthPortal } from "@/components/auth/auth-portal";
import { CardSkeleton } from "@/components/ui";
import { isSupabasePublicEnvConfigured } from "@/lib/env";
import { getAuthenticatedContext } from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "Reset Password",
};

async function ResetPasswordLoader({
  searchParams,
}: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  await connection();
  const configured = isSupabasePublicEnvConfigured();
  const [params, ctx] = await Promise.all([
    searchParams,
    configured ? getAuthenticatedContext() : Promise.resolve(null),
  ]);

  const inRecoveryFlow = params.recovery === "1";

  return (
    <AuthPortal
      initialMode="reset"
      supabaseConfigured={configured}
      hasRecoverySession={Boolean(inRecoveryFlow && ctx)}
      recoveryEmail={inRecoveryFlow && ctx ? ctx.email : null}
    />
  );
}

export default function ResetPasswordPage(props: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <CardSkeleton />
        </div>
      }
    >
      <ResetPasswordLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
