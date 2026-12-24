import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { leadName } from "@/lib/stages";
import { formatMoney } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { saveContract } from "../actions";
import { ContractFields } from "../contract-fields";

export const metadata = { title: "New contract · The Virtual Circle" };

export default async function NewContractPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const [{ data: templates }, { data: leads }, { data: packages }, { data: sf }] = await Promise.all([
    supabase.from("document_templates").select("id, name, body_markdown, is_default, workspace_id").or(`workspace_id.is.null,workspace_id.eq.${workspace.id}`).order("is_default", { ascending: false }).order("name"),
    supabase.from("leads").select("id, first_name, last_name, email, company_name").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(500),
    supabase.from("service_packages").select("id, name, description, billing, hours_per_month, price_cents, currency, features, deposit_percent").eq("workspace_id", workspace.id).eq("is_active", true).order("position"),
    supabase.from("storefronts").select("display_name").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle(),
  ]);
  const template = templates?.find((t) => t.id === sp.template) ?? templates?.[0];
  let lead = leads?.find((l) => l.id === sp.lead);
  if (!lead && sp.lead && UUID.test(sp.lead)) lead = (await supabase.from("leads").select("id, first_name, last_name, email, company_name").eq("id", sp.lead).eq("workspace_id", workspace.id).maybeSingle()).data ?? undefined;
  const pkg = packages?.find((p) => p.id === sp.package);
  const deposit = pkg ? Math.round((pkg.price_cents * pkg.deposit_percent) / 100) : 0;
  const name = lead ? leadName({ ...lead, email: null }) : "";
  const signer = name === "No name" ? "" : name;
  const values: Record<string, string> = {
    provider_name: sf?.display_name ?? workspace.name, client_name: lead?.company_name || signer || "[client's name]",
    date: new Date().toLocaleDateString("en-US", { dateStyle: "long" }),
    services: pkg ? [pkg.description, ...(pkg.features as string[]).map((x) => `- ${x}`), pkg.hours_per_month && `- Up to ${Number(pkg.hours_per_month)} hours a month`].filter(Boolean).join("\n") : "- [what you will do]",
    price: pkg ? `${formatMoney(pkg.price_cents, pkg.currency)}${pkg.billing === "hourly" ? " an hour" : pkg.billing === "monthly_retainer" ? " a month" : ""}` : "[price]",
    deposit: pkg ? formatMoney(deposit, pkg.currency) : "[deposit]",
  };
  const body = (template?.body_markdown ?? "").replace(/\{\{\s*(\w+)\s*\}\}/g, (all: string, k: string) => values[k] ?? all);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader back={<Link href="/dashboard/contracts" className="hover:underline">← Contracts</Link>} title="New contract" />
      <Panel title="Start from" hint="Choose first, then edit the text below. Pressing “Fill in” starts the text again.">
        <form className="grid items-end gap-4 sm:grid-cols-4">
          <Field label="Template"><select name="template" defaultValue={template?.id} className={input}>{templates?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
          <Field label="For"><select name="lead" defaultValue={lead?.id ?? ""} className={input}><option value="">Someone new</option>{leads?.map((l) => <option key={l.id} value={l.id}>{leadName(l)}</option>)}</select></Field>
          <Field label="Package"><select name="package" defaultValue={pkg?.id ?? ""} className={input}><option value="">None</option>{packages?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Button type="submit" variant="outline">Fill in</Button>
        </form>
      </Panel>
      <Panel>
        <ActionForm key={`${template?.id}${lead?.id}${pkg?.id}`} action={saveContract.bind(null, null)} submit="Save draft">
          <ContractFields v={{ title: `${template?.name ?? "Contract"}${pkg ? `: ${pkg.name}` : ""}`, body, signer_name: signer, signer_email: lead?.email ?? "", deposit: String(deposit / 100), currency: pkg?.currency ?? "USD", lead_id: lead?.id ?? "", service_package_id: pkg?.id ?? "" }} />
        </ActionForm>
      </Panel>
    </div>
  );
}
