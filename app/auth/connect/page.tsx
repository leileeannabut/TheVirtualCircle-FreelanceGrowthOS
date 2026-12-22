import type { Metadata } from "next";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { pendingLogin } from "@/lib/portal-login";
import { connectPortalLogin, skipPortalLogin } from "./actions";

export const metadata: Metadata = { title: "Connect your login · The Virtual Circle", robots: { index: false } };

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in has expired or was already used. Please try again.",
  account: "Your VA Bootcamp account is not active. Please contact your trainer.",
  unavailable: "We couldn't check your VA Bootcamp login just now. Please try again, or sign in with your email.",
  taken: "This account is already connected to another VA Bootcamp login.",
};
const linkClass = "mt-4 flex h-10 w-full items-center justify-center rounded-full border border-neutral-300 bg-white px-4 text-sm font-medium hover:bg-neutral-50";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const { problem } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const wait = problem ? null : await pendingLogin();

  return (
    <main className="tvc grid min-h-screen place-items-center bg-neutral-50 p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Logo className="h-8" /></div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 shadow-sm">
          {!wait ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Sign in with The Virtual Circle</h1>
              <p role={problem ? "alert" : undefined} className="mt-2 text-sm text-neutral-600">
                {problem ? PROBLEMS[problem] ?? PROBLEMS.unavailable : "Use your VA Bootcamp login to open this site."}
              </p>
              <a href="/auth/portal" className={linkClass}>Continue</a>
              <a href="/login" className="mt-4 block text-center text-sm text-neutral-600 underline">Sign in with email or Google</a>
            </>
          ) : !user ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Hi, {wait.name}</h1>
              <p className="mt-2 text-sm text-neutral-600">
                Sign in here once so we know which account is yours, or create one. After that, your VA Bootcamp login opens it.
                If you use an emailed link, open it on this device.
              </p>
              <a href="/login?next=/auth/connect" className={linkClass}>Continue</a>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Connect your login?</h1>
              <p className="mt-2 text-sm text-neutral-600">
                Next time, <strong>{wait.name}</strong>&rsquo;s VA Bootcamp login will open this account: <strong>{user.email}</strong>.
              </p>
              <form action={connectPortalLogin} className="mt-6"><Button type="submit" className="w-full">Connect</Button></form>
              <form action={skipPortalLogin} className="mt-3"><Button type="submit" variant="outline" className="w-full">Not now</Button></form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
