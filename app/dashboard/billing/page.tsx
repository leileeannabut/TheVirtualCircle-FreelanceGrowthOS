import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, CreditCard, Sparkles } from "lucide-react";
import { requireWorkspace } from "@/lib/dashboard";
import { FREE_HIGHLIGHTS, hasPaidPlan, PAID_TIERS, PLANS, TOPUP_PACK, type PlanTier } from "@/lib/plans";
import { formatMoney, formatNumber, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { buyCreditTopUp } from "@/app/dashboard/actions";
import { openBillingPortal, startCheckout } from "./actions";

export const metadata = { title: "Billing" };

const ERRORS: Record<string, string> = {
  forbidden: "Only workspace owners and admins can change billing.",
  price: "That plan isn't available right now. Run scripts/setup-stripe.mjs or contact support.",
  workspace: "We couldn't load your workspace.",
};

function features(t: PlanTier) {
  const p = PLANS[t];
  return [
    `${formatNumber(p.leadCreditsMonthly)} lead credits / month`,
    p.activeCampaignsLimit ? `${p.activeCampaignsLimit} active campaign` : "Unlimited campaigns",
    `${formatNumber(p.emailsMonthly)} emails / month`,
    p.aiGenerationsMonthly ? `${p.aiGenerationsMonthly} AI generations` : "Unlimited AI copy (fair use)",
    p.activeContractsLimit ? `${p.activeContractsLimit} active contracts` : "Unlimited contracts & e-sign",
    p.funnelsLimit ? `${p.funnelsLimit} published funnel${p.funnelsLimit > 1 ? "s" : ""}` : "Unlimited funnels",
    ...(p.funnelAbTesting ? ["Funnel A/B testing"] : []),
    ...(p.storefrontsLimit > 1 ? [`${p.storefrontsLimit} storefronts`] : []),
    ...(p.customDomain ? ["Custom domain"] : []),
    p.removePoweredBy ? "No platform branding" : "“Powered by” badge",
    ...(p.clientPortal ? [p.whiteLabelPortal ? "White-label client portal" : "Client portal"] : []),
    ...(p.customSowTemplates ? ["Custom SOW templates"] : []),
    p.connectFeeBps ? `${(p.connectFeeBps / 100).toFixed(1)}% payment fee` : "0% platform payment fee",
  ];
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const interval = sp.interval === "year" ? "year" : "month";
  const { supabase, workspace, role } = await requireWorkspace();
  const canManage = role === "owner" || role === "admin";

  const [{ data: ws }, { data: sub }, { data: balance }] = await Promise.all([
    supabase.from("workspaces").select("subscription_status, stripe_customer_id, plan_tier").eq("id", workspace.id).single(),
    supabase.from("subscriptions").select("tier, interval, status, current_period_end, cancel_at_period_end")
      .eq("workspace_id", workspace.id).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("credit_balances").select("monthly_balance, rollover_balance").eq("workspace_id", workspace.id).maybeSingle(),
  ]);
  const currentTier = (ws?.plan_tier ?? workspace.plan_tier) as PlanTier;
  const live = !!ws && hasPaidPlan(currentTier, ws.subscription_status);

  return (
    <main className="mx-auto max-w-6xl space-y-8 p-6 lg:p-10">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
        <p className="text-sm text-neutral-500">Plans, payment method, invoices and credit top-ups.</p>
      </header>

      {sp.welcome && !live && (
        <Banner tone="indigo" icon={<Sparkles className="size-5" />}>
          Your storefront is free to publish. Choose a plan when you want more than the page.
        </Banner>
      )}
      {sp.checkout === "success" && (
        <Banner tone="green" icon={<CheckCircle2 className="size-5" />}>
          Payment received. Your plan activates in a few seconds; refresh if it hasn't updated yet.
        </Banner>
      )}
      {sp.error && <Banner tone="red" icon={<AlertTriangle className="size-5" />}>{ERRORS[sp.error] ?? "Something went wrong."}</Banner>}
      {ws?.subscription_status === "past_due" && (
        <Banner tone="red" icon={<AlertTriangle className="size-5" />}>
          Your last payment failed. Update your card to keep your storefront online.
        </Banner>
      )}

      {!live && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">Free plan</h2>
            <Badge tone="green">active</Badge>
          </div>
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {FREE_HIGHLIGHTS.map((f) => (
              <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden />{f}</li>
            ))}
          </ul>
        </section>
      )}

      {live && sub && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-6">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">{PLANS[sub.tier as PlanTier].name} plan</h2>
              <Badge tone={sub.status === "past_due" ? "red" : "green"}>{sub.status.replace("_", " ")}</Badge>
            </div>
            <p className="mt-1 text-sm text-neutral-500">
              Billed {sub.interval === "year" ? "annually" : "monthly"} ·{" "}
              {sub.cancel_at_period_end ? "Ends" : "Renews"} {new Date(sub.current_period_end).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </p>
          </div>
          {canManage && (
            <form action={openBillingPortal}>
              <Button type="submit" variant="outline"><CreditCard className="size-4" /> Manage billing & invoices</Button>
            </form>
          )}
        </section>
      )}

      <section aria-labelledby="plans">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 id="plans" className="text-lg font-semibold">{live ? "Change plan" : "Upgrade your plan"}</h2>
          <div className="inline-flex rounded-full border border-neutral-200 bg-white p-1 text-sm" role="group" aria-label="Billing interval">
            {(["month", "year"] as const).map((i) => (
              <Link key={i} href={`?interval=${i}${sp.welcome ? "&welcome=1" : ""}`} scroll={false} aria-current={interval === i}
                    className={cn("rounded-full px-4 py-1.5", interval === i ? "bg-neutral-900 text-white" : "text-neutral-600")}>
                {i === "month" ? "Monthly" : <>Annual <span className={interval === i ? "text-emerald-300" : "text-emerald-700"}>−20%</span></>}
              </Link>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {PAID_TIERS.map((t) => {
            const p = PLANS[t];
            const perMonth = interval === "year" ? p.annualPriceCentsPerMonth : p.monthlyPriceCents;
            const isCurrent = live && currentTier === t;
            const popular = t === "growth";
            return (
              <article key={t} className={cn("flex flex-col rounded-2xl border bg-white p-6",
                                              popular ? "border-brand-600 ring-1 ring-brand-600" : "border-neutral-200")}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{p.name}</h3>
                  {popular && <Badge tone="violet">Most popular</Badge>}
                </div>
                <p className="mt-4"><span className="text-4xl font-semibold tracking-tight">{formatMoney(perMonth)}</span>
                  <span className="text-sm text-neutral-500"> /month</span></p>
                <p className="h-5 text-xs text-neutral-500">
                  {interval === "year" ? `${formatMoney(perMonth * 12)} billed yearly` : ""}
                </p>
                <ul className="mt-5 flex-1 space-y-2 text-sm">
                  {features(t).map((f) => (
                    <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden />{f}</li>
                  ))}
                </ul>
                <form action={startCheckout} className="mt-6">
                  <input type="hidden" name="tier" value={t} />
                  <input type="hidden" name="interval" value={interval} />
                  <Button type="submit" className="w-full" variant={popular ? "default" : "outline"} disabled={isCurrent || !canManage}>
                    {isCurrent ? "Current plan" : live ? `Switch to ${p.name}` : `Start ${p.name}`}
                  </Button>
                </form>
              </article>
            );
          })}
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-6">
        <div>
          <h2 className="font-semibold">Lead credit top-up</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {formatNumber(TOPUP_PACK.credits)} credits for {formatMoney(TOPUP_PACK.priceCents)}. Top-up credits roll over and never expire.
            {balance && <> You have <strong className="text-neutral-900">{formatNumber(balance.monthly_balance + balance.rollover_balance)}</strong> credits now.</>}
          </p>
        </div>
        <form action={buyCreditTopUp}>
          <Button type="submit" variant="outline" disabled={!live || !canManage}>Buy {formatNumber(TOPUP_PACK.credits)} credits</Button>
        </form>
      </section>
    </main>
  );
}

function Banner({ tone, icon, children }: { tone: "indigo" | "green" | "red"; icon: ReactNode; children: ReactNode }) {
  const cls = { indigo: "bg-brand-50 text-navy-900", green: "bg-emerald-50 text-emerald-900", red: "bg-red-50 text-red-800" }[tone];
  return <div role="status" className={cn("flex items-center gap-3 rounded-xl p-4 text-sm", cls)}>{icon}<span>{children}</span></div>;
}
