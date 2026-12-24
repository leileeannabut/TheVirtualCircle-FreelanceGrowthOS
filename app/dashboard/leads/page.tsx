import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { leadName, SOURCES, stageLabel, STAGES } from "@/lib/stages";
import { cn, formatNumber } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { addLead, importCsv } from "./actions";
import { LeadFields } from "./lead-fields";

export const metadata: Metadata = { title: "Leads · The Virtual Circle" };
const PER_PAGE = 50;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, workspace } = await requireWorkspace();
  const stage = STAGES.find((s) => s.key === sp.stage)?.key;
  const q = (sp.q ?? "").replace(/[^\p{L}\p{N}@.\-_+ ]/gu, "").trim().slice(0, 80);
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  let list = supabase.from("leads").select("id, first_name, last_name, email, company_name, stage, source, created_at", { count: "exact" }).eq("workspace_id", workspace.id);
  if (stage) list = list.eq("stage", stage);
  if (q) list = list.or(["first_name", "last_name", "email", "company_name"].map((c) => `${c}.ilike."%${q}%"`).join(","));
  const { data: leads, count } = await list.order("created_at", { ascending: false }).range((page - 1) * PER_PAGE, page * PER_PAGE - 1);
  const total = count ?? 0;
  const href = (p: Record<string, string | number | undefined>) =>
    `/dashboard/leads?${new URLSearchParams(Object.entries({ stage, q: q || undefined, ...p }).filter(([, v]) => v).map(([k, v]) => [k, String(v)]))}`;
  const free = workspace.plan_tier === "free";

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Leads" hint="Everyone who booked a call, filled in a funnel, or was added by you." />

      {free ? (
        <Panel><p className="text-sm">On Free you see everyone who books a call. <Link href="/dashboard/billing" className="font-medium underline">Upgrade</Link> to add and import your own leads.</p></Panel>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <details className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <summary className="cursor-pointer font-semibold">Add a person</summary>
            <ActionForm action={addLead} submit="Add lead" clear className="mt-4 space-y-4"><LeadFields /></ActionForm>
          </details>
          <details className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
            <summary className="cursor-pointer font-semibold">Import a list</summary>
            <ActionForm action={importCsv} submit="Import" clear className="mt-4 space-y-4">
              <Field label="CSV file" hint="Needs a column named Email. First name, Last name, Company, Title, Phone, LinkedIn and Opening line are read too. Your LinkedIn connections export works.">
                <input type="file" name="file" accept=".csv,text/csv" required className={input} />
              </Field>
            </ActionForm>
          </details>
        </div>
      )}

      <Panel>
        <form className="flex flex-wrap gap-2" action="/dashboard/leads">
          {stage && <input type="hidden" name="stage" value={stage} />}
          <input name="q" defaultValue={q} placeholder="Name, email or company" aria-label="Search leads" className={cn(input, "max-w-sm flex-1")} />
          <Button type="submit" variant="outline">Search</Button>
        </form>
        <nav aria-label="Stage" className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {[{ key: undefined, label: "All" }, ...STAGES].map((s) => (
            <Link key={s.label} href={href({ stage: s.key, page: undefined })} aria-current={stage === s.key ? "page" : undefined}
                  className={cn("shrink-0 rounded-full border px-3 py-2 text-sm", stage === s.key ? "border-navy-900 bg-navy-900 text-white" : "border-neutral-300 hover:bg-neutral-50")}>{s.label}</Link>
          ))}
        </nav>

        <ul className="mt-4 divide-y divide-neutral-100">
          {(leads ?? []).map((l) => (
            <li key={l.id}>
              <Link href={`/dashboard/leads/${l.id}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 hover:bg-neutral-50">
                <span className="min-w-0">
                  <span className="block font-medium">{leadName(l)}</span>
                  <span className="block text-sm break-all text-neutral-600">{[l.company_name, l.email].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex items-center gap-3 text-sm text-neutral-600">{SOURCES[l.source] ?? l.source}
                  <Badge tone={l.stage === "closed_won" ? "green" : l.stage === "new" ? "neutral" : l.stage === "closed_lost" ? "red" : "blue"}>{stageLabel(l.stage)}</Badge></span>
              </Link>
            </li>
          ))}
        </ul>
        {!leads?.length && <p className="py-10 text-center text-sm text-neutral-600">{q || stage ? "Nobody matches." : "Nobody here yet. People who book a call on your storefront show up by themselves."}</p>}
        {total > PER_PAGE && (
          <div className="mt-4 flex items-center justify-between text-sm">
            {page > 1 ? <Link className="font-medium underline" href={href({ page: page - 1 })}>Previous</Link> : <span />}
            <span>{formatNumber((page - 1) * PER_PAGE + 1)} to {formatNumber(Math.min(page * PER_PAGE, total))} of {formatNumber(total)}</span>
            {page * PER_PAGE < total ? <Link className="font-medium underline" href={href({ page: page + 1 })}>Next</Link> : <span />}
          </div>
        )}
      </Panel>
    </div>
  );
}
