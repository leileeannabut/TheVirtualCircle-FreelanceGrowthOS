"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Field, input } from "@/components/ui/form";
import { saveCampaign } from "../actions";

type Step = { subject: string; body: string; delay_days: number };
export type CampaignValues = { name: string; mailbox_id: string; timezone: string; send_days: number[]; from: number; to: number; daily_cap: number; steps: Step[] };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hour = (m: number) => new Date(Date.UTC(2020, 0, 1, 0, m)).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "UTC" });

export function CampaignEditor({ id, initial, mailboxes, timezones, locked }: { id: string; initial: CampaignValues; mailboxes: { id: string; email: string }[]; timezones: string[]; locked: boolean }) {
  const [c, set] = useState(initial);
  const put = (p: Partial<CampaignValues>) => set((x) => ({ ...x, ...p }));
  const step = (i: number, p: Partial<Step>) => put({ steps: c.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  return (
    <ActionForm action={saveCampaign.bind(null, id)} submit={locked ? "Pause the campaign to change it" : "Save campaign"} disabled={locked}>
      <input type="hidden" name="campaign" value={JSON.stringify(c)} />
      <fieldset disabled={locked} className="min-w-0 space-y-5 disabled:opacity-70">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Campaign name"><input className={input} value={c.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} /></Field>
          <Field label="Send from"><select className={input} value={c.mailbox_id} onChange={(e) => put({ mailbox_id: e.target.value })}>
            <option value="">Choose a Gmail account</option>{mailboxes.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}</select></Field>
        </div>
        {c.steps.map((s, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-neutral-200 p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{i === 0 ? "First email" : `Follow-up ${i}`}</h3>
              {i > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => put({ steps: c.steps.filter((_, k) => k !== i) })}>Remove</Button>}</div>
            {i > 0 && <Field label="Days to wait after the email before"><input type="number" min={1} max={60} className={`${input} max-w-28`} value={s.delay_days} onChange={(e) => step(i, { delay_days: Number(e.target.value) })} /></Field>}
            <Field label="Subject" hint={i > 0 ? "Leave empty to answer in the same conversation." : undefined}><input className={input} value={s.subject} maxLength={200} onChange={(e) => step(i, { subject: e.target.value })} /></Field>
            <Field label="Message"><textarea rows={9} className={input} value={s.body} maxLength={8000} onChange={(e) => step(i, { body: e.target.value })} /></Field>
          </div>
        ))}
        <p className="text-xs text-neutral-600">These are filled in for each person: {"{{first_name}}, {{last_name}}, {{company}}, {{title}}, {{icebreaker}} (their personal opening line), {{storefront_url}}, {{my_name}}"}. Your name, address and an unsubscribe link are added below every email.</p>
        {c.steps.length < 8 && <Button type="button" variant="outline" size="sm" onClick={() => put({ steps: [...c.steps, { subject: "", body: "", delay_days: 3 }] })}>Add a follow-up</Button>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><span className="text-sm font-medium">Send on</span>
            <div className="mt-1 flex flex-wrap gap-3">{DAYS.map((d, i) => (
              <label key={d} className="flex min-h-9 items-center gap-1.5 text-sm"><input type="checkbox" checked={c.send_days.includes(i)} onChange={(e) => put({ send_days: e.target.checked ? [...c.send_days, i].sort() : c.send_days.filter((x) => x !== i) })} />{d}</label>))}</div></div>
          <Field label="From"><select className={input} value={c.from} onChange={(e) => put({ from: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h * 60}>{hour(h * 60)}</option>)}</select></Field>
          <Field label="Until"><select className={input} value={c.to} onChange={(e) => put({ to: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={(h + 1) * 60}>{h === 23 ? "Midnight" : hour((h + 1) * 60)}</option>)}</select></Field>
          <Field label="Time zone" hint="Use the zone your leads are in."><select className={input} value={c.timezone} onChange={(e) => put({ timezone: e.target.value })}>{timezones.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Most emails a day" hint="Start with 20 for a new account. The most is 50."><input type="number" min={1} max={50} className={input} value={c.daily_cap} onChange={(e) => put({ daily_cap: Number(e.target.value) })} /></Field>
        </div>
      </fieldset>
    </ActionForm>
  );
}

export function PeoplePicker({ leads }: { leads: { id: string; name: string; detail: string }[] }) {
  const [on, set] = useState<string[]>([]);
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={on.length === leads.length} onChange={(e) => set(e.target.checked ? leads.map((l) => l.id) : [])} />Choose all {leads.length}</label>
      <ul className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-neutral-200 p-3">
        {leads.map((l) => <li key={l.id}><label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" name="lead" value={l.id} checked={on.includes(l.id)} onChange={(e) => set(e.target.checked ? [...on, l.id] : on.filter((x) => x !== l.id))} />
          <span className="min-w-0"><span className="font-medium">{l.name}</span> <span className="break-all text-neutral-600">{l.detail}</span></span></label></li>)}
      </ul>
    </div>
  );
}
