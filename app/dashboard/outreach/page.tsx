import type { Metadata } from "next";
import Link from "next/link";
import { getDashboardOverview, requireWorkspace } from "@/lib/dashboard";
import { gmailReady } from "@/lib/features";
import { formatNumber } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/ui/form";
import { disconnectMailbox, newCampaign } from "./actions";

export const metadata: Metadata = { title: "Outreach · The Virtual Circle" };

const GMAIL: Record<string, string> = {
  connected: "Your Gmail is connected.",
  cancelled: "Gmail was not connected.",
  failed: "Google did not connect your Gmail. Please try again.",
  scope: "Gmail was not connected, because the box “Send email on your behalf” was not ticked. Try again and tick it.",
};

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const [{ supabase, workspace }, data, { gmail }] = await Promise.all([requireWorkspace(), getDashboardOverview(), searchParams]);
  const [{ data: campaigns }, { data: boxes }, { data: ws }] = await Promise.all([
    supabase.from("campaigns").select("id, name, status, campaign_enrollments(count)").eq("workspace_id", workspace.id).neq("status", "archived").order("created_at", { ascending: false }),
    supabase.from("mailboxes").select("id, email_address, is_active").eq("workspace_id", workspace.id).order("created_at"),
    supabase.from("workspaces").select("business_address").eq("id", workspace.id).single(),
  ]);
  const free = workspace.plan_tier === "free", ready = gmailReady();

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Outreach" hint={free ? "Email sequences from your own Gmail, on every paid plan." : `${formatNumber(data.usage?.emails_sent ?? 0)} of ${formatNumber(data.usage?.email_quota ?? data.plan.emails_monthly)} emails sent this month. Up to 50 a day from each Gmail account.`}>
        <form action={newCampaign}><Button type="submit">New campaign</Button></form>
      </PageHeader>
      {gmail && GMAIL[gmail] && <p role="status" className={`rounded-lg p-4 text-sm ${gmail === "connected" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>{GMAIL[gmail]}</p>}
      {free && <Panel><p className="text-sm">You can write a campaign now. <Link href="/dashboard/billing" className="font-medium underline">Upgrade</Link> to send it.</p></Panel>}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel title="Campaigns" className="lg:col-span-2">
          <ul className="divide-y divide-neutral-100">
            {(campaigns ?? []).map((c) => (
              <li key={c.id}><Link href={`/dashboard/outreach/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-neutral-50">
                <span className="font-medium">{c.name}</span>
                <span className="flex items-center gap-3 text-sm text-neutral-600">People: {(c.campaign_enrollments as { count: number }[])[0]?.count ?? 0} <Badge tone={c.status === "active" ? "green" : "neutral"}>{c.status === "active" ? "running" : c.status}</Badge></span>
              </Link></li>
            ))}
          </ul>
          {!campaigns?.length && <p className="text-sm text-neutral-600">No campaigns yet.</p>}
        </Panel>
        <div className="space-y-4">
          <Panel title="Your Gmail" hint={ready ? "Emails go out from your own address, so replies come to your inbox. We can only send; we cannot read your mail." : "Sending from Gmail is coming soon. You can already write campaigns and add people."}>
            <ul className="space-y-3 text-sm">
              {(boxes ?? []).map((b) => (
                <li key={b.id} className="space-y-2"><span className="font-medium break-all">{b.email_address}</span>{" "}<Badge tone={b.is_active ? "green" : "red"}>{b.is_active ? "connected" : "not connected"}</Badge>
                  {b.is_active && <ActionForm action={disconnectMailbox.bind(null, b.id)} submit="Disconnect" size="sm" variant="outline" confirm="Disconnect this Gmail? Campaigns that use it stop sending." className="space-y-2" />}
                </li>
              ))}
            </ul>
            {ready && !free && <form action="/dashboard/outreach/connect" method="post" className="mt-4"><Button type="submit" variant="outline">{boxes?.length ? "Connect a Gmail account" : "Connect my Gmail"}</Button></form>}
          </Panel>
          {!ws?.business_address && <Panel title="Add your business address"><p className="text-sm">The law asks for a postal address in every outreach email. A PO box is fine. <Link href="/dashboard/settings" className="font-medium underline">Add it in Settings</Link></p></Panel>}
        </div>
      </div>
    </div>
  );
}
