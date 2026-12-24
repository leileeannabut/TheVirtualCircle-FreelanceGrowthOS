import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { hashToken } from "@/lib/secrets";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { accessibleTextColor, formatMoney } from "@/lib/utils";
import { LinkedText } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/form";
import { Progress } from "@/components/ui/progress";

export const metadata: Metadata = { title: "Client page", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Portal = {
  client: string; provider: string; accent: string | null; white_label: boolean; payment_details: string | null;
  work: { id: string; name: string; status: string; hours: number | null; minutes_this_month: number; time: { day: string; minutes: number; what: string }[];
          tasks: { title: string; status: string; due: string | null; url: string | null }[]; links: { label: string; url: string }[] }[];
  invoices: { number: string; status: string; total: number; currency: string; due: string | null; note: string | null; lines: { what: string; quantity: number; amount: number }[] }[];
};
const TASK: Record<string, string> = { todo: "To do", in_progress: "In progress", in_review: "Ready for your review", done: "Done" };
const hrs = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;

export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { data, error } = await createSupabaseAdminClient().rpc("get_portal", { p_token_hash: hashToken((await params).token) });
  if (error) throw new Error(error.message);
  const p = data as Portal | null;
  if (!p) return <main className="grid min-h-screen place-items-center bg-neutral-50 p-6 text-center"><div><h1 className="text-2xl font-semibold">This page is not open</h1><p className="mt-2">Ask your assistant for a new link.</p></div></main>;
  const due = p.invoices.some((i) => i.status === "open");
  return (
    <main style={{ "--accent-text": accessibleTextColor(p.accent ?? "#0d1b2a") } as CSSProperties} className="min-h-screen bg-neutral-50 px-4 py-8 text-neutral-900 sm:py-12">
      <div className="mx-auto max-w-4xl space-y-6">
        <header><p className="font-medium text-[var(--accent-text)]">{p.provider}</p><h1 className="text-3xl font-semibold break-words">Hello, {p.client}</h1></header>
        <Panel title="Invoices">
          {p.invoices.length ? <ul className="divide-y divide-neutral-100">{p.invoices.map((i) => (
            <li key={i.number} className="py-3"><details><summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3"><span className="font-medium">{i.number}</span><span className="flex items-center gap-3">{formatMoney(i.total, i.currency)}<Badge tone={i.status === "paid" ? "green" : "amber"}>{i.status === "paid" ? "paid" : i.due ? `due ${i.due}` : "to pay"}</Badge></span></summary>
              <ul className="mt-2 space-y-1 text-sm">{i.lines.map((l, k) => <li key={k} className="flex justify-between gap-4"><span className="break-words">{l.what}{Number(l.quantity) !== 1 && ` × ${Number(l.quantity)}`}</span><span>{formatMoney(l.amount, i.currency)}</span></li>)}</ul>{i.note && <p className="mt-2 text-sm whitespace-pre-wrap">{i.note}</p>}</details></li>))}</ul>
            : <p className="text-sm text-neutral-600">No invoices.</p>}
          {due && p.payment_details && <div className="mt-4 rounded-lg bg-neutral-50 p-4 text-sm"><p className="font-semibold">How to pay</p><LinkedText text={p.payment_details} /></div>}
        </Panel>
        {p.work.map((w) => (
          <Panel key={w.id} title={<>{w.name} {w.status !== "active" && <Badge>{w.status}</Badge>}</>}>
            <div className="space-y-6">
              <div className="space-y-2"><p className="text-sm">{hrs(w.minutes_this_month)}{w.hours ? ` of ${Number(w.hours)}h` : ""} used this month</p>{!!w.hours && <Progress value={w.minutes_this_month} max={Number(w.hours) * 60} label="Hours used" />}</div>
              {w.tasks.length > 0 && <div><h3 className="text-sm font-semibold">Tasks</h3><ul className="mt-1 divide-y divide-neutral-100 text-sm">{w.tasks.map((t, k) => <li key={k} className="flex flex-wrap justify-between gap-2 py-2"><span className="break-words">{t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer" className="underline">{t.title}</a> : t.title}{t.due && <span className="text-neutral-500"> due {t.due}</span>}</span><Badge tone={t.status === "done" ? "green" : t.status === "in_review" ? "amber" : "neutral"}>{TASK[t.status]}</Badge></li>)}</ul></div>}
              {w.links.length > 0 && <div><h3 className="text-sm font-semibold">Shared links</h3><ul className="mt-1 space-y-1 text-sm">{w.links.map((l, k) => <li key={k}><a href={l.url} target="_blank" rel="noopener noreferrer" className="underline">{l.label}</a></li>)}</ul></div>}
              {w.time.length > 0 && <details><summary className="cursor-pointer text-sm font-semibold">Time log</summary><ul className="mt-1 divide-y divide-neutral-100 text-sm">{w.time.map((t, k) => <li key={k} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words"><span className="text-neutral-500">{t.day}</span> {t.what}</span><span className="shrink-0">{hrs(t.minutes)}</span></li>)}</ul></details>}
            </div>
          </Panel>
        ))}
        {!p.white_label && <p className="text-center text-xs text-neutral-500">Powered by The Virtual Circle</p>}
      </div>
    </main>
  );
}
