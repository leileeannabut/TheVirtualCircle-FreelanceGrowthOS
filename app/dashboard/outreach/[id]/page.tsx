import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { leadName } from "@/lib/stages";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Panel } from "@/components/ui/form";
import { LocalTime } from "@/components/dashboard/local-time";
import { addPeople, markReplied, setCampaignStatus, setEnrollment } from "../actions";
import { CampaignEditor, PeoplePicker } from "./campaign-editor";

export const metadata = { title: "Campaign · The Virtual Circle" };
const STATUS: Record<string, string> = { active: "waiting for the next email", paused: "stopped", replied: "replied", completed: "all emails sent", bounced: "email did not arrive", unsubscribed: "unsubscribed" };
/** Postgres gives a range as text: "[540,1020)". */
const range = (r: string) => (r.match(/\d+/g) ?? ["540", "1020"]).map(Number) as [number, number];

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: c } = await supabase.from("campaigns").select("*").eq("id", id).eq("workspace_id", workspace.id).neq("status", "archived").maybeSingle();
  if (!c) notFound();
  const [{ data: steps }, { data: boxes }, { data: people }, { data: leads }, { data: blocked }] = await Promise.all([
    supabase.from("campaign_steps").select("subject_template, body_template, delay_days").eq("campaign_id", id).order("position"),
    supabase.from("mailboxes").select("id, email_address").eq("workspace_id", workspace.id).eq("is_active", true),
    supabase.from("campaign_enrollments").select("id, status, current_step, next_run_at, lead:leads(id, first_name, last_name, email)").eq("campaign_id", id).order("enrolled_at", { ascending: false }).limit(1000),
    supabase.from("leads").select("id, first_name, last_name, email, company_name").eq("workspace_id", workspace.id).not("email", "is", null).in("stage", ["new", "contacted"]).order("created_at", { ascending: false }).limit(1000),
    supabase.from("suppressions").select("email").eq("workspace_id", workspace.id),
  ]);
  type Row = { id: string; status: string; current_step: number; next_run_at: string | null; lead: { id: string; first_name: string | null; last_name: string | null; email: string } };
  const rows = (people ?? []) as unknown as Row[];
  const has = new Set(rows.map((r) => r.lead.id)), no = new Set((blocked ?? []).map((b) => b.email));
  const free = (leads ?? []).filter((l) => !has.has(l.id) && !no.has(l.email));
  const active = c.status === "active";
  const [from, to] = range(c.send_window);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader back={<Link href="/dashboard/outreach" className="hover:underline">← Outreach</Link>}
                  title={<>{c.name} <Badge tone={active ? "green" : "neutral"}>{active ? "running" : c.status}</Badge></>} />
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <Panel title="Emails" className="lg:col-span-3">
          <CampaignEditor id={id} locked={active} timezones={[...new Set([c.timezone as string, "UTC", ...Intl.supportedValuesOf("timeZone")])].sort()}
                          mailboxes={(boxes ?? []).map((b) => ({ id: b.id, email: b.email_address }))}
                          initial={{ name: c.name, mailbox_id: (boxes ?? []).some((b) => b.id === c.mailbox_id) ? c.mailbox_id : "", timezone: c.timezone, send_days: c.send_days, from, to, daily_cap: Math.min(c.daily_cap, 50),
                                     steps: steps?.length ? steps.map((s) => ({ subject: s.subject_template ?? "", body: s.body_template, delay_days: s.delay_days })) : [{ subject: "", body: "", delay_days: 0 }] }} />
        </Panel>
        <div className="space-y-4 lg:col-span-2">
          <Panel title={active ? "Running" : "Not running"} hint={active ? "Emails go out one by one during your sending hours." : "Save your changes first, then start. Only write to people who have a reason to hear from you."}>
            <div className="flex flex-wrap items-start gap-3">
              <ActionForm key={c.status} action={setCampaignStatus.bind(null, id, active ? "paused" : "active")} submit={active ? "Pause" : "Start campaign"} variant={active ? "outline" : "default"} className="space-y-2" />
              {!active && <ActionForm action={setCampaignStatus.bind(null, id, "archived")} submit="Delete" variant="ghost" confirm="Delete this campaign? The emails it sent stay in each lead's history." className="space-y-2" />}
            </div>
          </Panel>
          <Panel title="Add people">
            {free.length ? <ActionForm key={rows.length} action={addPeople.bind(null, id)} submit="Add to campaign" variant="outline"><PeoplePicker leads={free.map((l) => ({ id: l.id, name: leadName(l), detail: l.company_name ?? l.email }))} /></ActionForm>
              : <p className="text-sm text-neutral-600">Nobody left to add. <Link href="/dashboard/leads" className="font-medium underline">Add leads</Link> with an email first.</p>}
          </Panel>
        </div>
      </div>
      <Panel title={`People (${rows.length})`} hint="We cannot read your inbox. When someone answers, press “They replied” so their follow-ups stop.">
        <ul className="divide-y divide-neutral-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0"><Link href={`/dashboard/leads/${r.lead.id}`} className="font-medium hover:underline">{leadName(r.lead)}</Link>
                <span className="block text-neutral-600">{r.current_step} of {steps?.length ?? 0} sent, {STATUS[r.status] ?? r.status}{r.status === "active" && r.next_run_at && r.current_step > 0 && <> from <LocalTime iso={r.next_run_at} /></>}</span></span>
              {["active", "paused"].includes(r.status) && (
                <span className="flex flex-wrap gap-2">
                  <ActionForm action={markReplied.bind(null, r.lead.id)} submit="They replied" size="sm" variant="outline" className="contents" />
                  <ActionForm action={setEnrollment.bind(null, r.id, r.status === "paused")} submit={r.status === "paused" ? "Continue" : "Stop"} size="sm" variant="ghost" className="contents" />
                </span>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
