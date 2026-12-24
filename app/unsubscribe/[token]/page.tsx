import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false }, referrer: "no-referrer" };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> };

export default async function UnsubscribePage({ params, searchParams }: Props) {
  const [{ token }, { done }] = await Promise.all([params, searchParams]);
  const { data: name } = await createSupabaseAdminClient().rpc("unsubscribe_info", { p_token: token });

  // A button, not the link itself: mail scanners open links.
  async function stop() {
    "use server";
    const { error } = await createSupabaseAdminClient().rpc("unsubscribe_lead", { p_token: token });
    if (error) throw new Error("Could not unsubscribe");
    redirect(`/unsubscribe/${token}?done=1`);
  }
  return (
    <main className="grid min-h-screen place-items-center bg-neutral-50 p-6 text-center">
      <div className="max-w-md space-y-5">
        <h1 className="text-2xl font-semibold">{!name ? "This link does not work" : done ? "You are unsubscribed" : `Stop emails from ${name}?`}</h1>
        {!name ? <p>Please use the link from the latest email.</p>
          : done ? <p>{name} can no longer send you outreach emails from here.</p>
          : <form action={stop}><Button type="submit" size="lg">Unsubscribe</Button></form>}
      </div>
    </main>
  );
}
