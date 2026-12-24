import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, CheckCircle2, ExternalLink, Send, Users } from "lucide-react";
import { getDashboardOverview, requireWorkspace } from "@/lib/dashboard";
import { hasPaidPlan } from "@/lib/plans";
import { formatNumber } from "@/lib/utils";
import { StatCard } from "@/components/dashboard/stat-card";
import { CreditBalanceCard } from "@/components/dashboard/credit-balance-card";
import { UsageMeters } from "@/components/dashboard/usage-meters";
import { PipelineFunnel } from "@/components/dashboard/pipeline-funnel";
import { ViewsSparkline } from "@/components/dashboard/views-sparkline";
import { LocalTime } from "@/components/dashboard/local-time";
import { ActiveContracts } from "@/components/dashboard/active-contracts";

export const metadata: Metadata = { title: "Overview · The Virtual Circle" };

type Props = { searchParams: Promise<{ topup?: string }> };

export default async function DashboardPage({ searchParams }: Props) {
  const [{ user, supabase, workspace }, data, { topup }] = await Promise.all([
    requireWorkspace(), getDashboardOverview(), searchParams,
  ]);

  const { data: storefront } = await supabase
    .from("storefronts").select("slug, is_published").eq("workspace_id", workspace.id)
    .order("created_at").limit(1).maybeSingle();

  const { data: calls } = await supabase
    .from("bookings").select("id, invitee_name, invitee_email, invitee_company, notes, starts_at")
    .eq("workspace_id", workspace.id).eq("status", "confirmed").gte("starts_at", new Date().toISOString())
    .order("starts_at").limit(20);

  const totalLeads = Object.values(data.pipeline).reduce((a, b) => a + (b ?? 0), 0);
  const contacted = totalLeads - (data.pipeline.new ?? 0);
  const replied = (data.pipeline.replied ?? 0) + (data.pipeline.discovery_call ?? 0) +
                  (data.pipeline.proposal_sent ?? 0) + (data.pipeline.closed_won ?? 0);
  const replyRate = contacted > 0 ? Math.round((replied / contacted) * 100) : 0;
  const firstName = (user.user_metadata?.full_name as string | undefined)?.split(" ")[0];
  const inactive = !["active", "trialing"].includes(data.workspace.subscription_status);

  const paid = hasPaidPlan(data.workspace.plan_tier, data.workspace.subscription_status);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back{firstName ? `, ${firstName}` : ""}</h1>
          <p className="text-sm text-neutral-500">Here&apos;s how your VA business is growing.</p>
        </div>
        {storefront && (
          <Link href={`/${storefront.slug}`} target="_blank"
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50">
            {storefront.is_published ? "View storefront" : "Preview storefront (unpublished)"}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        )}
      </header>

      {inactive && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Your subscription is <strong>{data.workspace.subscription_status.replace("_", " ")}</strong> — your public storefront
          is hidden until billing is resolved. <Link href="/dashboard/billing" className="font-medium underline">Update billing</Link>
        </div>
      )}
      {topup === "success" && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="size-4" aria-hidden /> Payment received — your rollover credits will appear within a few seconds.
        </div>
      )}

      <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Leads in pipeline" value={formatNumber(totalLeads)} icon={Users}
                  hint={`${formatNumber(data.pipeline.new ?? 0)} not yet contacted`} />
        <StatCard title="Reply rate" value={`${replyRate}%`} icon={Send} hint={`${formatNumber(replied)} of ${formatNumber(contacted)} contacted`} />
        <StatCard title="Upcoming discovery calls" value={formatNumber(data.upcoming_bookings)} icon={CalendarCheck} hint="booked via your storefront" />
        <StatCard title="Deals won" value={formatNumber(data.pipeline.closed_won ?? 0)} icon={CheckCircle2} hint="all time" />
      </section>

      {!!calls?.length && (
        <section aria-label="Upcoming discovery calls" className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold">Upcoming discovery calls</h2>
          <ul className="mt-3 divide-y divide-neutral-100 text-sm">
            {calls.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
                <div className="min-w-0">
                  <div className="font-medium">{c.invitee_name}{c.invitee_company ? `, ${c.invitee_company}` : ""}</div>
                  <a href={`mailto:${c.invitee_email}`} className="break-all text-neutral-600 underline">{c.invitee_email}</a>
                  {c.notes && <p className="mt-1 break-words text-neutral-500">{c.notes}</p>}
                </div>
                <LocalTime iso={c.starts_at} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-4 lg:grid-cols-3">
        {paid ? <CreditBalanceCard credits={data.credits} usage={data.usage} drips={data.drips} /> : (
          <div className="flex flex-col items-start justify-center gap-3 rounded-xl border border-neutral-200 bg-white p-6 lg:col-span-2">
            <h2 className="text-xl font-semibold">You&apos;re on the Free plan</h2>
            <p className="text-sm text-neutral-600">Your storefront, packages and booking calendar are free. Upgrade to publish funnels that turn visitors into booked calls.</p>
            <Link href="/dashboard/billing" className="inline-flex h-10 items-center rounded-full bg-navy-900 px-5 text-sm font-medium text-white hover:bg-navy-800">Compare plans</Link>
          </div>
        )}
        <ViewsSparkline views={data.views} daily={data.views_daily} />
        <PipelineFunnel pipeline={data.pipeline} valueCents={data.pipeline_value_cents} />
        {paid && <UsageMeters usage={data.usage} plan={data.plan} activeCampaigns={data.active_campaigns}
                              activeContracts={data.active_contracts} />}
        <ActiveContracts contracts={data.contracts} />
      </section>
    </div>
  );
}
