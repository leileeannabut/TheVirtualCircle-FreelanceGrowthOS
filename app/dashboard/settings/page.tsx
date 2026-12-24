import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { domainsReady } from "@/lib/features";
import { PLANS } from "@/lib/plans";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { addDomain, checkDomain, removeDomain, saveBusiness } from "./actions";

export const metadata: Metadata = { title: "Settings · The Virtual Circle" };

export default async function SettingsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const [{ data: ws }, { data: storefronts }, { data: domains }] = await Promise.all([
    supabase.from("workspaces").select("name, business_address, payment_details").eq("id", workspace.id).single(),
    supabase.from("storefronts").select("id, display_name, slug").eq("workspace_id", workspace.id).order("created_at"),
    supabase.from("custom_domains").select("id, storefront_id, hostname, status, verification_token").eq("workspace_id", workspace.id),
  ]);
  const ready = domainsReady();
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Settings" />
      <Panel title="Your business">
        <ActionForm action={saveBusiness} submit="Save">
          <Field label="Business name"><input name="name" defaultValue={ws?.name} required maxLength={120} className={input} /></Field>
          <Field label="Business address" hint="Goes at the bottom of outreach emails (the law asks for it) and on invoices. A PO box is fine."><textarea name="address" rows={2} maxLength={300} defaultValue={ws?.business_address ?? ""} className={input} /></Field>
          <Field label="How clients pay you" hint="Your PayPal or Wise link, GCash number or bank details. Clients see this on invoices, after signing, and in their portal. The money goes straight to you; we take no fee and you mark payments as received.">
            <textarea name="payment" rows={5} maxLength={2000} defaultValue={ws?.payment_details ?? ""} placeholder={"PayPal: https://paypal.me/yourname\nWise: you@example.com"} className={input} /></Field>
        </ActionForm>
      </Panel>
      <Panel title="Your own web address" hint={!PLANS[workspace.plan_tier].customDomain ? "Part of the Growth and Agency plans." : ready ? "Show your storefront on an address you own, such as hire.yourname.com." : "Coming soon."}>
        {!PLANS[workspace.plan_tier].customDomain ? <Link href="/dashboard/billing" className="text-sm font-medium underline">Compare plans</Link> : ready && (
          <div className="space-y-6">{storefronts?.map((s) => {
            const d = domains?.find((x) => x.storefront_id === s.id);
            return (
              <div key={s.id} className="space-y-3"><h3 className="font-medium">{s.display_name}</h3>
                {!d ? <ActionForm action={addDomain.bind(null, s.id)} submit="Add address" variant="outline"><Field label="Web address"><input name="hostname" placeholder="hire.yourname.com" required className={input} /></Field></ActionForm> : (
                  <>
                    <p className="font-medium break-all">{d.hostname} <Badge tone={d.status === "verified" ? "green" : "amber"}>{d.status === "verified" ? "connected" : "waiting for records"}</Badge></p>
                    {d.status !== "verified" && <><p className="text-sm">Add these two records where you bought your domain:</p>
                      <dl className="space-y-2 rounded-lg bg-neutral-50 p-4 text-sm break-all"><div><dt className="font-medium">CNAME</dt><dd>{d.hostname} → {process.env.CUSTOM_DOMAIN_TARGET}</dd></div><div><dt className="font-medium">TXT</dt><dd>_tvc-verify.{d.hostname} → {d.verification_token}</dd></div></dl>
                      <ActionForm action={checkDomain.bind(null, d.id)} submit="Check now" className="space-y-2" /></>}
                    <ActionForm action={removeDomain.bind(null, d.id)} submit="Remove address" size="sm" variant="ghost" confirm={`Remove ${d.hostname}? Links with it stop working.`} className="space-y-2" />
                  </>
                )}
              </div>
            );
          })}</div>
        )}
      </Panel>
    </div>
  );
}
