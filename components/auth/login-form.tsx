"use client";

import { useActionState } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { sendMagicLink, signInWithGoogle, type LoginState } from "@/app/login/actions";
import { Button } from "@/components/ui/button";

export function LoginForm({ next, referral, signup }: { next: string; referral: string; signup: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });

  if (state.status === "sent") {
    return (
      <div role="status" className="mt-6 rounded-xl bg-brand-50 p-5 text-center">
        <MailCheck className="mx-auto size-8 text-brand-700" aria-hidden />
        <p className="mt-3 font-medium">Check your inbox</p>
        <p className="mt-1 text-sm text-neutral-600">We sent a sign-in link to <strong>{state.email}</strong>. It expires in 1 hour.</p>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-4">
      <form action={signInWithGoogle}>
        <input type="hidden" name="next" value={next} />
        <Button type="submit" variant="outline" className="w-full">
          <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8l4-3Z"/><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"/></svg>
          Continue with Google
        </Button>
      </form>
      <a href="/auth/portal" className="flex h-10 w-full items-center justify-center rounded-full border border-neutral-300 bg-white px-4 text-sm font-medium transition hover:bg-neutral-50">
        Sign in with The Virtual Circle
      </a>
      <div className="flex items-center gap-3 text-xs text-neutral-500"><span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" /></div>
      <form action={action} className="space-y-3">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="ref" value={referral} />
        <label className="block text-sm">
          <span className="font-medium">Work email</span>
          <input name="email" type="email" required autoComplete="email" placeholder="you@yourbusiness.com"
                 className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2.5 focus:border-brand-600 focus:outline-none" />
        </label>
        {state.status === "error" && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />} {signup ? "Email me a sign-up link" : "Email me a sign-in link"}
        </Button>
      </form>
    </div>
  );
}
