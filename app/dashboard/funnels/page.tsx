import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Workflow } from "lucide-react";
import { requireWorkspace } from "@/lib/dashboard";
import { FUNNEL_TEMPLATES } from "@/lib/funnels/templates";
import type { StepStats } from "@/lib/funnels/stats";
import { PLANS } from "@/lib/plans";
import { formatNumber } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createFunnelFromTemplate } from "./actions";

export const metadata: Metadata = { title: "Funnels · The Virtual Circle" };

const GOAL_LABEL = { book_call: "Book calls", lead_magnet: "Grow list", application: "Qualify leads", paid_offer: "Sell a package" } as const;
const STATUS_TONE = { draft: "neutral", published: "green", archived: "amber" } as const;

export default async function FunnelsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data: funnels } = await supabase.from("funnels")
    .select("id, name, slug, goal, status, created_at").eq("workspace_id", workspace.id).neq("status", "archived")
    .order("created_at", { ascending: false });

  const stats = await Promise.all((funnels ?? []).map(async (f) => {
    const { data } = await supabase.rpc("funnel_stats", { p_funnel: f.id });
    const steps = (data ?? []) as StepStats[];
    const entered = steps[0]?.visitors ?? 0;
    const converted = steps.reduce((n, s) => n + (s.kind === "booking" ? s.bookings : ["optin", "application"].includes(s.kind) ? s.submits : 0), 0);
    return { id: f.id, entered, converted };
  }));
  const plan = PLANS[workspace.plan_tier];
  const published = (funnels ?? []).filter((f) => f.status === "published").length;

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Funnels</h1>
          <p className="text-sm text-neutral-500">
            Multi-step pages on your own domain that turn visitors into booked calls and subscribers.
            {" "}{plan.funnelsLimit === 0
              ? <>Build drafts for free. <Link href="/dashboard/billing" className="font-medium underline">Upgrade</Link> to publish them.</>
              : <>{published} of {plan.funnelsLimit ?? "unlimited"} published.</>}
          </p>
        </div>
      </header>

      {(funnels?.length ?? 0) > 0 && (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr><th className="px-5 py-3 font-medium">Funnel</th><th className="px-5 py-3 font-medium">Goal</th>
                  <th className="px-5 py-3 font-medium">Status</th><th className="px-5 py-3 text-right font-medium">Visitors (30d)</th>
                  <th className="px-5 py-3 text-right font-medium">Conversions</th><th className="px-5 py-3 text-right font-medium">Rate</th></tr>
            </thead>
            <tbody>
              {funnels!.map((f) => {
                const s = stats.find((x) => x.id === f.id)!;
                return (
                  <tr key={f.id} className="border-t border-neutral-100 hover:bg-neutral-50">
                    <td className="px-5 py-3"><Link href={`/dashboard/funnels/${f.id}`} className="font-medium hover:underline">{f.name}</Link>
                      <div className="text-xs text-neutral-500">/f/{f.slug}</div></td>
                    <td className="px-5 py-3 text-neutral-600">{GOAL_LABEL[f.goal as keyof typeof GOAL_LABEL]}</td>
                    <td className="px-5 py-3"><Badge tone={STATUS_TONE[f.status as keyof typeof STATUS_TONE]}>{f.status}</Badge></td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(s.entered)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(s.converted)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{s.entered ? `${Math.round((s.converted / s.entered) * 100)}%` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <section aria-labelledby="templates">
        <h2 id="templates" className="text-lg font-semibold">Start from a proven template</h2>
        <p className="text-sm text-neutral-500">Created as a draft with your name and packages filled in. Edit every page before publishing.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {FUNNEL_TEMPLATES.map((t) => (
            <Card key={t.key} className="flex flex-col p-5">
              <div className="flex items-center gap-2">
                <Workflow className="size-4 text-brand-700" aria-hidden />
                <h3 className="font-semibold">{t.name}</h3>
              </div>
              <p className="mt-2 text-sm text-neutral-700">{t.summary}</p>
              <p className="mt-2 flex-1 text-xs text-neutral-500">{t.bestFor}</p>
              <ol className="mt-4 flex flex-wrap items-center gap-1 text-xs text-neutral-600">
                {t.steps.filter((s) => !t.steps.some((o) => (o.settings as { qualify?: { onFail: string } } | undefined)?.qualify?.onFail === s.slug))
                  .map((s, i, arr) => (
                    <li key={s.slug} className="flex items-center gap-1">
                      <span className="rounded bg-neutral-100 px-1.5 py-0.5">{s.name}</span>
                      {i < arr.length - 1 && <ArrowRight className="size-3 text-neutral-500" aria-hidden />}
                    </li>
                  ))}
              </ol>
              <form action={createFunnelFromTemplate} className="mt-4">
                <input type="hidden" name="template" value={t.key} />
                <Button type="submit" variant="outline" size="sm" className="w-full">Use template</Button>
              </form>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
