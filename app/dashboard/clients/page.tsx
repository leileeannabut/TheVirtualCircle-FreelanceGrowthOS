import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { formatMoney } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { addClient } from "./actions";

export const metadata: Metadata = { title: "Clients · The Virtual Circle" };

export default async function ClientsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("clients").select("id, company_name, primary_contact_name, primary_email, invoices(status, total_cents, currency)").eq("workspace_id", workspace.id).order("created_at", { ascending: false });
  const free = workspace.plan_tier === "free";
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Clients" hint="Hours, tasks and invoices for each client. A client is added by itself when they sign a contract." />
      {free ? <Panel><p className="text-sm">Hours, tasks and invoices are part of the paid plans. <Link href="/dashboard/billing" className="font-medium underline">Compare plans</Link></p></Panel> : (
        <details className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"><summary className="cursor-pointer font-semibold">Add a client</summary>
          <ActionForm action={addClient} submit="Add client" className="mt-4 space-y-4"><div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contact name"><input name="name" required maxLength={200} className={input} /></Field><Field label="Email"><input name="email" type="email" required className={input} /></Field><Field label="Company"><input name="company" maxLength={200} className={input} /></Field></div></ActionForm></details>
      )}
      <Panel>
        <ul className="divide-y divide-neutral-100">
          {data?.map((c) => {
            const due = new Map<string, number>();
            for (const i of c.invoices) if (i.status === "open") due.set(i.currency, (due.get(i.currency) ?? 0) + i.total_cents);
            return (
              <li key={c.id}><Link href={`/dashboard/clients/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-neutral-50">
                <span className="min-w-0"><span className="block font-medium">{c.company_name ?? c.primary_contact_name}</span><span className="block text-sm break-all text-neutral-600">{c.primary_email}</span></span>
                {due.size > 0 && <span className="text-sm">{[...due].map(([cur, n]) => formatMoney(n, cur)).join(" + ")} unpaid</span>}
              </Link></li>
            );
          })}
        </ul>
        {!data?.length && <p className="text-sm text-neutral-600">No clients yet.</p>}
      </Panel>
    </div>
  );
}
