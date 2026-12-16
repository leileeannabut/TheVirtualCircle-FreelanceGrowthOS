import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Logo } from "@/components/brand/logo";
import { LoginForm } from "@/components/auth/login-form";
import { safeNext } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in · The Virtual Circle" };

type Props = { searchParams: Promise<{ next?: string; ref?: string; mode?: string; error?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next, ref, mode, error } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims) redirect(safeNext(next));

  const signup = mode === "signup" || Boolean(ref);
  return (
    <main className="tvc grid min-h-screen place-items-center bg-neutral-50 p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Logo className="h-8" /></div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">{signup ? "Create your VA storefront" : "Welcome back"}</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {signup ? "Set up in about 5 minutes. No password needed." : "Sign in with a secure link, no password needed."}
          </p>
          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error === "link" ? "That sign-in link has expired or was already used. Request a new one below." : "Sign-in failed. Please try again."}
            </p>
          )}
          <LoginForm next={safeNext(next)} referral={ref && /^[a-z0-9-]{3,40}$/.test(ref) ? ref : ""} signup={signup} />
        </div>
        <p className="mt-6 text-center text-xs text-neutral-500">
          By continuing you agree to the Terms of Service and Privacy Policy.
        </p>
      </div>
    </main>
  );
}
