import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthPortal } from "@/components/auth/auth-portal";
import { CardSkeleton } from "@/components/ui";
import { isSupabasePublicEnvConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Sign In",
};

export default function LoginPage() {
  const configured = isSupabasePublicEnvConfigured();
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <CardSkeleton />
        </div>
      }
    >
      <AuthPortal initialMode="login" supabaseConfigured={configured} />
    </Suspense>
  );
}
