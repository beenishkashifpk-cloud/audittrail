import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthPortal } from "@/components/auth/auth-portal";
import { CardSkeleton } from "@/components/ui";
import { isSupabasePublicEnvConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Reset Password",
};

export default function ResetPasswordPage() {
  const configured = isSupabasePublicEnvConfigured();
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <CardSkeleton />
        </div>
      }
    >
      <AuthPortal initialMode="reset" supabaseConfigured={configured} />
    </Suspense>
  );
}
