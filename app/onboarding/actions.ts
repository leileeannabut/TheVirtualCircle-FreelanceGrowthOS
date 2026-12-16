"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generateOnboardingProfile } from "@/lib/onboarding/generate";
import { onboardingAnswersSchema } from "@/lib/onboarding/questions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type OnboardingState = { status: "idle" } | { status: "error"; message: string; step?: number };

// Which wizard step owns each field, so a server-side error sends the VA back to the right screen.
const FIELD_STEP: Record<string, number> = {
  displayName: 0, location: 0, niche: 1, nicheOther: 1, skills: 2, tools: 3, hourlyRate: 4, retainerFrom: 4,
  industries: 5, companySize: 5, yearsExperience: 6, standoutResult: 6, timezone: 6,
};

export async function finishOnboarding(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  let raw: unknown;
  try { raw = JSON.parse(String(formData.get("answers") ?? "")); } catch { return { status: "error", message: "Please try again." }; }
  const parsed = onboardingAnswersSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { status: "error", message: issue.message, step: FIELD_STEP[String(issue.path[0])] };
  }
  const answers = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/onboarding");

  // Normally created in /auth/callback; idempotent, so safe to call again.
  const { data: workspaceId, error: wsErr } = await supabase.rpc("bootstrap_workspace", { p_name: answers.displayName });
  if (wsErr || !workspaceId) return { status: "error", message: "We couldn't set up your account. Please try again." };

  const { profile, source } = await generateOnboardingProfile(answers, { workspaceId, userId: user.id });

  const { error } = await supabase.rpc("complete_onboarding", {
    p_workspace: workspaceId,
    p: {
      display_name: answers.displayName,
      slug: answers.displayName,
      location: answers.location,
      timezone: answers.timezone,
      ...profile,
      tools: answers.tools,
      answers: { ...answers, copy_source: source } satisfies Record<string, unknown>,
    },
  });
  if (error) return { status: "error", message: "Saving your storefront failed. Please try again." };

  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/storefront?welcome=1");
}

export async function getToolsCatalog() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("tools").select("slug, name, category").order("category").order("name");
  return z.array(z.object({ slug: z.string(), name: z.string(), category: z.string() })).parse(data ?? []);
}
