import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { aiConfigured } from "@/lib/ai/router";
import { Logo } from "@/components/brand/logo";
import { OnboardingWizard } from "@/components/onboarding/wizard";
import { getToolsCatalog } from "./actions";

export const metadata: Metadata = { title: "Set up your storefront · The Virtual Circle" };

export default async function OnboardingPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/onboarding");

  const { data: done } = await supabase.from("workspace_members")
    .select("workspace:workspaces!inner(onboarding_completed_at)").eq("user_id", user.id)
    .not("workspace.onboarding_completed_at", "is", null).limit(1);
  if (done?.length) redirect("/dashboard");

  const tools = await getToolsCatalog();
  return (
    <main className="tvc min-h-screen bg-neutral-50">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-6"><Logo /></div>
      </header>
      <OnboardingWizard
        tools={tools}
        defaultName={(user.user_metadata?.full_name as string | undefined) ?? ""}
        aiEnabled={aiConfigured()}
      />
    </main>
  );
}
