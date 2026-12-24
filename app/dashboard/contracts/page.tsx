import type { Metadata } from "next";
import Link from "next/link";
import { requireWorkspace } from "@/lib/dashboard";
import { contractStatus } from "@/lib/contract-status";
import { PLANS } from "@/lib/plans";
import { formatMoney } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Panel } from "@/components/ui/form";

export const metadata: Metadata = { title: "Contracts · The Virtual Circle" };

export default async function ContractsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("contracts").select("id, title, status, expires_at, archived_at, deposit_amount_cents, currency, deposit_paid_at, contract_signers(name, role)")
    .eq("workspace_id", workspace.id).order("updated_at", { ascending: false }).limit(500);
  const active = (data ?? []).filter((c) => !c.archived_at && !["voided", "declined", "expired"].includes(c.status)), rest = (data ?? []).filter((c) => !active.includes(c));
  const plan = PLANS[workspace.plan_tier];
  const list = (rows: typeof active) => (
    <ul className="divide-y divide-neutral-100">
      {rows.map((c) => (
        <li key={c.id}><Link href={`/dashboard/contracts/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-neutral-50">
          <span className="min-w-0"><span className="block font-medium break-words">{c.title}</span><span className="block text-sm text-neutral-600">{c.contract_signers.find((s) => s.role === "client")?.name}</span></span>
          <span className="flex items-center gap-3 text-sm text-neutral-600">{c.deposit_amount_cents > 0 && `${formatMoney(c.deposit_amount_cents, c.currency)} deposit${c.deposit_paid_at ? " received" : ""}`}
            <Badge tone={contractStatus(c).tone}>{contractStatus(c).label}</Badge></span>
        </Link></li>
      ))}
    </ul>
  );
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader title="Contracts" hint={plan.activeContractsLimit ? `${active.length} of ${plan.activeContractsLimit} active on your plan. Archive a finished contract to make room.` : "Write it, sign it, and send your client a private link to sign."}>
        {plan.customSowTemplates && <Link href="/dashboard/contracts/templates" className="inline-flex h-10 items-center rounded-full border border-neutral-300 bg-white px-4 text-sm font-medium">My templates</Link>}
        <Link href="/dashboard/contracts/new" className="inline-flex h-10 items-center rounded-full bg-navy-900 px-4 text-sm font-medium text-white">New contract</Link>
      </PageHeader>
      <Panel title="Active">{active.length ? list(active) : <p className="text-sm text-neutral-600">No active contracts.</p>}</Panel>
      {rest.length > 0 && <Panel title="Archived and cancelled">{list(rest)}</Panel>}
    </div>
  );
}
