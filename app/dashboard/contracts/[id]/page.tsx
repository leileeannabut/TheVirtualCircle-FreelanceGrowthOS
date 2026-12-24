import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { UUID } from "@/lib/actions";
import { contractStatus } from "@/lib/contract-status";
import { CONSENT, INTENT } from "@/lib/esign";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/utils";
import { ContractPaper, type Signature } from "@/components/contract-paper";
import { ActionForm, PrintButton } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, input, PageHeader, Panel } from "@/components/ui/form";
import { LocalTime } from "@/components/dashboard/local-time";
import { archiveContract, cancelContract, depositReceived, newLink, saveContract, signAndSend } from "../actions";
import { ContractFields } from "../contract-fields";

export const metadata = { title: "Contract · The Virtual Circle" };
const EVENTS: Record<string, string> = { created: "Draft made", version_created: "Text saved", consent_given: "Agreed to sign electronically", signed: "Signed", sent: "Private link made", viewed: "Link opened", declined: "Declined", voided: "Cancelled", completed: "Signed by both", deposit_paid: "Deposit marked received" };

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data: c } = await supabase.from("contracts").select("*, contract_signers(id, role, name, email)").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!c) notFound();
  const [{ data: v }, { data: events }, { data: signatures }] = await Promise.all([
    supabase.from("contract_versions").select("body_markdown, content_sha256").eq("id", c.current_version_id).single(),
    supabase.from("contract_audit_events").select("id, event, occurred_at, signer_id").eq("contract_id", id).order("id"),
    createSupabaseAdminClient().rpc("contract_signatures", { p_contract: id }), // membership was checked by the read above
  ]);
  const signers = c.contract_signers as { id: string; role: string; name: string; email: string }[];
  const client = signers.find((s) => s.role === "client");
  const s = contractStatus(c), draft = c.status === "draft", out = ["sent", "viewed"].includes(c.status), deposit = formatMoney(c.deposit_amount_cents, c.currency);
  const mailto = client && { to: client.email, subject: `Please sign: ${c.title}`, body: `Hi ${client.name.split(" ")[0]},\n\nHere is our agreement. You can read and sign it online:\n{{link}}\n\nThe link works for 30 days.\n` };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8 print:p-0">
      <PageHeader back={<Link href="/dashboard/contracts" className="hover:underline">← Contracts</Link>} title={<>{c.title} <Badge tone={s.tone}>{s.label}</Badge></>} hint={client && `For ${client.name}, ${client.email}`}>
        <PrintButton />
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-3 print:block">
        <div className="space-y-4 lg:col-span-2">
          {draft ? (
            <Panel title="Edit the draft"><ActionForm action={saveContract.bind(null, id)} submit="Save draft">
              <ContractFields v={{ title: c.title, body: v!.body_markdown, signer_name: client?.name ?? "", signer_email: client?.email ?? "", deposit: String(c.deposit_amount_cents / 100), currency: c.currency, lead_id: c.lead_id ?? "", service_package_id: c.service_package_id ?? "" }} />
            </ActionForm></Panel>
          ) : <ContractPaper body={v!.body_markdown} sha256={v!.content_sha256} signatures={(signatures as Signature[]) ?? []} />}
        </div>
        <div className="space-y-4 print:hidden">
          {draft && (
            <Panel title="Sign and send" hint="Save your changes first. After you sign, the text is locked and you get a private link for your client.">
              <ActionForm key={v!.content_sha256} action={signAndSend.bind(null, id, v!.content_sha256)} submit="Sign and get the link" mailto={mailto}>
                <Field label="Your full legal name"><input name="name" required maxLength={120} autoComplete="name" className={input} /></Field>
                <label className="flex gap-2 text-sm"><input type="checkbox" name="agree" className="mt-1 shrink-0" /><span>{CONSENT} {INTENT}</span></label>
              </ActionForm>
            </Panel>
          )}
          {out && <Panel title="Waiting for your client" hint={<>The link works until <LocalTime iso={c.expires_at} />. Lost it? Make a new one.</>}>
            <ActionForm action={newLink.bind(null, id)} submit="Make a new link" variant="outline" mailto={mailto} /></Panel>}
          {c.status === "signed" && (
            <Panel title="Signed by both">
              <div className="space-y-4 text-sm">
                {c.client_id && <p><Link href={`/dashboard/clients/${c.client_id}`} className="font-medium underline">Open the client page</Link> to log hours and send invoices.</p>}
                {c.deposit_amount_cents > 0 && (c.deposit_paid_at ? <p>{deposit} deposit received.</p> : <div className="space-y-2"><p>{deposit} deposit is due.</p><ActionForm action={depositReceived.bind(null, id)} submit="Mark deposit received" className="space-y-2" /></div>)}
                <ActionForm action={newLink.bind(null, id)} submit="Make a link to the signed copy" variant="outline" size="sm" className="space-y-2" />
              </div>
            </Panel>
          )}
          {(draft || out) && <Panel><ActionForm action={cancelContract.bind(null, id)} submit="Cancel this contract" variant="outline" size="sm" confirm="Cancel this contract? The client's link stops working." /></Panel>}
          {c.status === "signed" && !c.archived_at && <Panel><ActionForm action={archiveContract.bind(null, id)} submit="Archive" variant="outline" size="sm" confirm="Archive this contract? It stays valid and you can still open it." /></Panel>}
          <Panel title="Record">
            <ol className="space-y-2 text-sm">{events?.map((e) => <li key={e.id}><span className="font-medium">{EVENTS[e.event] ?? e.event}</span>{e.signer_id && `, ${signers.find((x) => x.id === e.signer_id)?.name ?? ""}`}<span className="block text-neutral-500"><LocalTime iso={e.occurred_at} /></span></li>)}</ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}
