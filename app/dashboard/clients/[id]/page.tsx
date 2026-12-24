import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { PLANS } from "@/lib/plans";
import { formatMoney } from "@/lib/utils";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { addLink, addTask, addWork, closePortal, createInvoice, logTime, portalLink, removeRow, saveWork, setTask } from "../actions";
import { InvoiceLines } from "./invoice-lines";

export const metadata = { title: "Client · The Virtual Circle" };
const TASK = { todo: "To do", in_progress: "Working on it", in_review: "To review", done: "Done" } as const;
const hrs = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: c } = await supabase.from("clients").select("id, company_name, primary_contact_name, primary_email, portal_enabled").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!c) notFound();
  const [{ data: work }, { data: invoices }, { data: packages }, { data: contracts }] = await Promise.all([
    supabase.from("engagements").select("id, status, retainer_hours_per_month, hourly_rate_cents, package:service_packages(name), time_entries(id, worked_on, minutes, description, invoice_id), deliverables(id, title, status, due_on, link_url, visible_to_client), shared_links(id, label, url)")
      .eq("client_id", id).order("created_at", { ascending: false }).order("worked_on", { referencedTable: "time_entries", ascending: false }).limit(200, { referencedTable: "time_entries" }),
    supabase.from("invoices").select("id, number, status, total_cents, currency, due_date").eq("client_id", id).order("created_at", { ascending: false }),
    supabase.from("service_packages").select("id, name").eq("workspace_id", workspace.id).eq("is_active", true).order("position"),
    supabase.from("contracts").select("id, title").eq("client_id", id),
  ]);
  const plan = PLANS[workspace.plan_tier], today = new Date().toISOString().slice(0, 10), month = today.slice(0, 7);
  const name = (w: { package: unknown }) => ((Array.isArray(w.package) ? w.package[0] : w.package) as { name: string } | null)?.name ?? "Our work together";
  const x = (table: "time_entries" | "deliverables" | "shared_links", row: string) => <ActionForm action={removeRow.bind(null, table, row)} submit="Remove" size="sm" variant="ghost" confirm="Remove this?" className="contents" />;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader back={<Link href="/dashboard/clients" className="hover:underline">← Clients</Link>} title={c.company_name ?? c.primary_contact_name} hint={<>{c.primary_contact_name}, <a className="break-all underline" href={`mailto:${c.primary_email}`}>{c.primary_email}</a></>} />
      {workspace.plan_tier === "free" ? <Panel><p className="text-sm">Hours, tasks and invoices are part of the paid plans. <Link href="/dashboard/billing" className="font-medium underline">Compare plans</Link></p></Panel> : (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {work?.map((w) => {
              const used = w.time_entries.filter((t) => t.worked_on.startsWith(month)).reduce((n, t) => n + t.minutes, 0);
              return (
                <Panel key={w.id} title={<>{name(w)} {w.status !== "active" && <Badge>{w.status}</Badge>}</>} hint={`${hrs(used)}${w.retainer_hours_per_month ? ` of ${Number(w.retainer_hours_per_month)}h` : ""} this month`}>
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold">Hours</h3>
                      <ActionForm action={logTime.bind(null, w.id)} submit="Log time" size="sm" clear className="mt-2 space-y-2">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[9.5rem_5rem_5rem_1fr]">
                          <input type="date" name="day" defaultValue={today} aria-label="Day" required className={`${input} col-span-2 sm:col-span-1`} />
                          <input name="h" type="number" min={0} max={24} step="any" placeholder="Hours" aria-label="Hours" className={input} /><input name="m" type="number" min={0} max={59} placeholder="Min" aria-label="Minutes" className={input} />
                          <input name="what" placeholder="What you did" aria-label="What you did" required maxLength={500} className={`${input} col-span-2 sm:col-span-1`} />
                        </div>
                      </ActionForm>
                      <ul className="mt-3 divide-y divide-neutral-100 text-sm">{w.time_entries.slice(0, 30).map((t) => <li key={t.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 break-words"><span className="text-neutral-500">{t.worked_on}</span> {t.description}</span><span className="flex shrink-0 items-center gap-2 font-medium">{hrs(t.minutes)} {t.invoice_id ? <Badge>billed</Badge> : x("time_entries", t.id)}</span></li>)}</ul>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold">Tasks</h3>
                      <ActionForm action={addTask.bind(null, w.id)} submit="Add task" size="sm" variant="outline" clear className="mt-2 space-y-2">
                        <div className="grid gap-2 sm:grid-cols-3"><input name="title" placeholder="Task" aria-label="Task" required maxLength={200} className={input} /><input name="url" placeholder="Link to the file" aria-label="Link" className={input} /><input type="date" name="due" aria-label="Due" className={input} /></div>
                        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hidden" />Hide from the client</label>
                      </ActionForm>
                      <ul className="mt-3 divide-y divide-neutral-100 text-sm">{w.deliverables.map((d) => (
                        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 break-words">{d.link_url ? <a href={d.link_url} target="_blank" rel="noopener noreferrer" className="underline">{d.title}</a> : d.title}{d.due_on && <span className="text-neutral-500"> due {d.due_on}</span>}{!d.visible_to_client && <span className="text-neutral-500"> (hidden)</span>}</span>
                          <span className="flex items-center gap-2"><ActionForm key={d.status} action={setTask.bind(null, d.id)} submit="Set" size="sm" variant="outline" className="flex items-center gap-2"><select name="status" defaultValue={d.status} aria-label={`Status of ${d.title}`} className="rounded-lg border border-neutral-300 px-2 py-1">{Object.entries(TASK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></ActionForm>{x("deliverables", d.id)}</span></li>))}</ul>
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold">Shared links</h3>
                      <ActionForm action={addLink.bind(null, w.id)} submit="Add link" size="sm" variant="outline" clear className="mt-2 space-y-2"><div className="grid gap-2 sm:grid-cols-2"><input name="label" placeholder="Name, for example Shared folder" aria-label="Name" required maxLength={120} className={input} /><input name="url" placeholder="https://" aria-label="Web address" required className={input} /></div></ActionForm>
                      <ul className="mt-3 divide-y divide-neutral-100 text-sm">{w.shared_links.map((k) => <li key={k.id} className="flex items-center justify-between gap-3 py-2"><a href={k.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words underline">{k.label}</a>{x("shared_links", k.id)}</li>)}</ul>
                    </div>
                    <details><summary className="cursor-pointer text-sm font-semibold">Hours a month, rate and status</summary>
                      <ActionForm action={saveWork.bind(null, w.id)} submit="Save" size="sm" className="mt-3 space-y-3"><div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Hours a month"><input name="hours" type="number" step="any" min={0} defaultValue={w.retainer_hours_per_month ?? ""} className={input} /></Field><Field label="Rate an hour"><input name="rate" inputMode="decimal" defaultValue={w.hourly_rate_cents ? w.hourly_rate_cents / 100 : ""} className={input} /></Field>
                        <Field label="Status"><select name="status" defaultValue={w.status} className={input}><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select></Field></div></ActionForm></details>
                  </div>
                </Panel>
              );
            })}
            <details open={!work?.length} className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"><summary className="cursor-pointer font-semibold">Add work for this client</summary>
              <ActionForm action={addWork.bind(null, id)} submit="Add work" clear className="mt-4 space-y-4"><div className="grid gap-4 sm:grid-cols-3">
                <Field label="Package"><select name="package" className={input}><option value="">None</option>{packages?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Hours a month"><input name="hours" type="number" step="any" min={0} className={input} /></Field><Field label="Rate an hour"><input name="rate" inputMode="decimal" className={input} /></Field></div></ActionForm></details>
          </div>

          <div className="space-y-4">
            <Panel title="Client portal" hint={plan.clientPortal ? "One private page where your client sees hours, tasks, links and invoices." : "A private page for your client is part of the Growth and Agency plans."}>
              {plan.clientPortal && <div className="space-y-4">
                <ActionForm action={portalLink.bind(null, id)} submit={c.portal_enabled ? "Make a new link" : "Open the portal"} variant="outline" confirm={c.portal_enabled ? "Make a new link? The link your client has now stops working." : undefined}
                            mailto={{ to: c.primary_email, subject: "Your client page", body: `Hi ${c.primary_contact_name.split(" ")[0]},\n\nHere you can always see our hours, tasks and invoices:\n{{link}}\n\nPlease keep this link private.\n` }} />
                {c.portal_enabled && <ActionForm action={closePortal.bind(null, id)} submit="Close the portal" variant="ghost" size="sm" confirm="Close the portal? The client's link stops working." />}
              </div>}
            </Panel>
            <Panel title="Invoices">
              <ul className="divide-y divide-neutral-100 text-sm">{invoices?.map((i) => <li key={i.id}><Link href={`/dashboard/invoices/${i.id}`} className="flex items-center justify-between gap-2 py-2 hover:bg-neutral-50"><span className="font-medium">{i.number}</span><span>{formatMoney(i.total_cents, i.currency)}</span><Badge tone={i.status === "paid" ? "green" : i.status === "open" ? "amber" : "neutral"}>{i.status === "open" ? (i.due_date && i.due_date < today ? "overdue" : "unpaid") : i.status === "void" ? "cancelled" : i.status}</Badge></Link></li>)}</ul>
              <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">New invoice</summary>
                <ActionForm action={createInvoice.bind(null, id)} submit="Create invoice" className="mt-3 space-y-3">
                  <InvoiceLines />
                  {!!work?.length && <><Field label="For"><select name="engagement" className={input}>{work.map((w) => <option key={w.id} value={w.id}>{name(w)}</option>)}</select></Field>
                    <label className="flex gap-2 text-sm"><input type="checkbox" name="bill_hours" />Add all hours not billed yet, at the hourly rate</label></>}
                  <div className="grid grid-cols-2 gap-2"><Field label="Due"><input type="date" name="due" className={input} /></Field><Field label="Currency"><input name="currency" defaultValue="USD" maxLength={3} className={input} /></Field></div>
                  <Field label="Note"><textarea name="note" rows={2} maxLength={1000} className={input} /></Field>
                </ActionForm></details>
            </Panel>
            {!!contracts?.length && <Panel title="Contracts"><ul className="space-y-2 text-sm">{contracts.map((k) => <li key={k.id}><Link href={`/dashboard/contracts/${k.id}`} className="font-medium underline">{k.title}</Link></li>)}</ul></Panel>}
          </div>
        </div>
      )}
    </div>
  );
}
