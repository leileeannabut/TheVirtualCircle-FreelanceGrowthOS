import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { formatMoney } from "@/lib/utils";
import { LinkedText } from "@/components/markdown";
import { ActionForm, PrintButton } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/form";
import { setInvoice } from "../../clients/actions";

export const metadata = { title: "Invoice · The Virtual Circle" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: i } = await supabase.from("invoices").select("*, client:clients(id, company_name, primary_contact_name, primary_email), invoice_line_items(id, description, quantity, unit_amount_cents, amount_cents)").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!i) notFound();
  const [{ data: ws }, { data: sf }] = await Promise.all([
    supabase.from("workspaces").select("payment_details, business_address").eq("id", workspace.id).single(),
    supabase.from("storefronts").select("display_name").eq("workspace_id", workspace.id).order("created_at").limit(1).maybeSingle(),
  ]);
  const money = (n: number) => formatMoney(n, i.currency), c = i.client;
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6 lg:p-8 print:p-0">
      <PageHeader back={<Link href={`/dashboard/clients/${c.id}`} className="hover:underline">← {c.company_name ?? c.primary_contact_name}</Link>} title={<>{i.number} <Badge tone={i.status === "paid" ? "green" : i.status === "open" ? "amber" : "neutral"}>{i.status === "open" ? "unpaid" : i.status === "void" ? "cancelled" : i.status}</Badge></>}
                  hint="Save it as a PDF and send it to your client. If you opened a portal for them, it is there too.">
        <PrintButton />
        {i.status === "open" && <ActionForm action={setInvoice.bind(null, id, "paid")} submit="Mark as paid" className="contents" />}
        {i.status === "paid" && <ActionForm action={setInvoice.bind(null, id, "open")} submit="Not paid after all" variant="outline" className="contents" />}
        {i.status === "open" && <ActionForm action={setInvoice.bind(null, id, "void")} submit="Cancel" variant="ghost" confirm="Cancel this invoice? Its hours can be billed again." className="contents" />}
      </PageHeader>
      {!ws?.payment_details && <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900 print:hidden">Your client cannot see how to pay yet. <Link href="/dashboard/settings" className="font-medium underline">Add your payment details</Link></p>}
      <article className="rounded-xl border border-neutral-200 bg-white p-6 sm:p-10 print:border-0 print:p-0">
        <div className="flex flex-wrap justify-between gap-6">
          <div><p className="text-xl font-semibold">{sf?.display_name ?? workspace.name}</p>{ws?.business_address && <p className="text-sm whitespace-pre-wrap text-neutral-600">{ws.business_address}</p>}</div>
          <div className="text-sm sm:text-right"><p className="text-xl font-semibold">Invoice {i.number}</p><p>Date: {i.created_at.slice(0, 10)}</p>{i.due_date && <p>Due: {i.due_date}</p>}</div>
        </div>
        <div className="mt-8 text-sm"><p className="text-neutral-600">For</p><p className="font-medium">{c.company_name ?? c.primary_contact_name}</p>{c.company_name && <p>{c.primary_contact_name}</p>}<p className="break-all">{c.primary_email}</p></div>
        <table className="mt-8 w-full text-sm"><thead><tr className="border-b border-neutral-300 text-left"><th className="py-2">What for</th><th className="py-2 text-right">Quantity</th><th className="py-2 text-right">Amount</th></tr></thead>
          <tbody>{i.invoice_line_items.map((l: { id: string; description: string; quantity: number; amount_cents: number }) => <tr key={l.id} className="border-b border-neutral-100"><td className="py-3 pr-3 break-words">{l.description}</td><td className="py-3 text-right tabular-nums">{Number(l.quantity)}</td><td className="py-3 text-right tabular-nums">{money(l.amount_cents)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={2} className="pt-4 text-right font-semibold">Total ({i.currency})</td><td className="pt-4 text-right text-lg font-semibold tabular-nums">{money(i.total_cents)}</td></tr></tfoot></table>
        {i.note && <p className="mt-8 text-sm whitespace-pre-wrap">{i.note}</p>}
        {i.status === "paid" ? <p className="mt-8 font-semibold">Paid. Thank you.</p> : ws?.payment_details && <div className="mt-8 text-sm"><p className="font-semibold">How to pay</p><LinkedText text={ws.payment_details} /></div>}
      </article>
    </div>
  );
}
