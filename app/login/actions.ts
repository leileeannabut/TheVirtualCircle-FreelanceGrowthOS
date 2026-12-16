"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/hosts";
import { safeNext } from "@/lib/auth";

export type LoginState = { status: "idle" } | { status: "sent"; email: string } | { status: "error"; message: string };

const emailInput = z.object({
  email: z.email("Enter a valid email address").max(254),
  next: z.string().optional(),
  ref: z.string().regex(/^[a-z0-9-]{3,40}$/).optional().or(z.literal("")),
});

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = emailInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid email" };
  const { email, next, ref } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const callback = new URL(appUrl("/auth/callback"));
  callback.searchParams.set("next", safeNext(next));
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: callback.toString(), shouldCreateUser: true, data: ref ? { referred_by: ref } : undefined },
  });
  if (error) {
    return { status: "error", message: error.status === 429 ? "Too many attempts. Please wait a minute and try again." : "We couldn't send the link. Please try again." };
  }
  return { status: "sent", email };
}

export async function signInWithGoogle(formData: FormData) {
  const supabase = await createSupabaseServerClient();
  const callback = new URL(appUrl("/auth/callback"));
  callback.searchParams.set("next", safeNext(formData.get("next")));
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}
