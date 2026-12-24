import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { safeUrl } from "@/lib/csv";
import { leadName, SOURCES, stageLabel, STAGES } from "@/lib/stages";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { input, PageHeader, Panel } from "@/components/ui/form";
import { LocalTime } from "@/components/dashboard/local-time";
import { addNote, blockEmails, deleteLead, saveLead, setStage } from "../actions";
import { LeadFields } from "../lead-fields";

export const metadata = { title: "Lead · The Virtual Circle" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: lead } = await supabase.from("leads").select("*").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!lead) notFound();
  const [{ data: activity }, { data: messages }, { data: contracts }, { data: blocked }] = await Promise.all([
    supabase.from("lead_activities").select("id, kind, body, metadata, created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(100),
    supabase.from("messages").select("id, subject, body_text, status, created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(50),
    supabase.from("contracts").select("id, title, status").eq("lead_id", id).order("created_at", { ascending: false }),
    lead.email ? supabase.from("suppressions").select("reason").eq("workspace_id", workspace.id).eq("email", lead.email).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const timeline = [
    ...(activity ?? []).map((a) => ({ id: `a${a.id}`, at: a.created_at as string, title: a.kind === "note" ? "Note" : (a.body as string), text: a.kind === "note" ? (a.body as string) : null,
      answers: Object.entries((a.metadata as { answers?: Record<string, unknown> })?.answers ?? {}) })),
    ...(messages ?? []).map((m) => ({ id: m.id as string, at: m.created_at as string, title: m.status === "sent" ? `Email sent: ${m.subject}` : m.status === "failed" ? `Email not sent: ${m.subject}` : "Email is being sent", text: m.body_text as string | null, answers: [] as [string, unknown][] })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const link = safeUrl(lead.linkedin_url);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader back={<Link href="/dashboard/leads" className="hover:underline">← Leads</Link>}
                  title={<>{leadName(lead)} <Badge tone="blue">{stageLabel(lead.stage)}</Badge></>}
                  hint={[lead.title, lead.company_name, SOURCES[lead.source]].filter(Boolean).join(" · ")}>
        {lead.email && <a href={`mailto:${lead.email}`} className="inline-flex h-10 items-center rounded-full border border-neutral-300 bg-white px-4 text-sm font-medium">Email</a>}
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-full border border-neutral-300 bg-white px-4 text-sm font-medium">Profile</a>}
        <Link href={`/dashboard/contracts/new?lead=${id}`} className="inline-flex h-10 items-center rounded-full bg-navy-900 px-4 text-sm font-medium text-white">Make a contract</Link>
      </PageHeader>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Panel title="History">
            <ActionForm action={addNote.bind(null, id)} submit="Add note" size="sm" variant="outline" clear className="space-y-2">
              <textarea name="body" rows={2} maxLength={4000} aria-label="Note" placeholder="What did you talk about?" className={input} />
            </ActionForm>
            <ul className="mt-5 divide-y divide-neutral-100">
              {timeline.map((t) => (
                <li key={t.id} className="py-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-x-4"><span className="font-medium break-words">{t.title}</span><span className="text-neutral-500"><LocalTime iso={t.at} /></span></div>
                  {t.text && <p className="mt-1 break-words whitespace-pre-wrap text-neutral-700">{t.text}</p>}
                  {t.answers.length > 0 && (
                    <dl className="mt-2 grid gap-x-4 gap-y-1 rounded-lg bg-neutral-50 p-3 sm:grid-cols-[auto_1fr]">
                      {t.answers.map(([k, v]) => <div key={k} className="contents"><dt className="text-neutral-500 first-letter:uppercase">{k.replace(/[_-]/g, " ")}</dt><dd className="break-words">{String(v)}</dd></div>)}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
            {!timeline.length && <p className="mt-4 text-sm text-neutral-600">Nothing yet.</p>}
          </Panel>
          <Panel title="Details">
            <ActionForm action={saveLead.bind(null, id)} submit="Save"><LeadFields v={lead} /></ActionForm>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Stage" hint="Follow-up emails stop as soon as you move someone past Contacted, for example to Replied.">
            <ActionForm action={setStage.bind(null, id)} submit="Move" size="sm" className="space-y-3">
              <select name="stage" defaultValue={lead.stage} aria-label="Stage" className={input}>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
            </ActionForm>
          </Panel>
          {!!contracts?.length && (
            <Panel title="Contracts"><ul className="space-y-2 text-sm">{contracts.map((c) => <li key={c.id}><Link className="font-medium underline" href={`/dashboard/contracts/${c.id}`}>{c.title}</Link> <span className="text-neutral-600">{c.status}</span></li>)}</ul></Panel>
          )}
          <Panel title="Emails and data">
            <div className="space-y-4 text-sm">
              {blocked ? <p>{blocked.reason === "unsubscribe" ? "This person unsubscribed." : "Outreach emails to this person are blocked."}</p>
                : lead.email && <ActionForm action={blockEmails.bind(null, id)} submit="Block outreach emails" size="sm" variant="outline" className="space-y-2" />}
              <ActionForm action={deleteLead.bind(null, id)} submit="Delete lead" size="sm" variant="outline" confirm="Delete this person and their history? This cannot be undone." className="space-y-2" />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
