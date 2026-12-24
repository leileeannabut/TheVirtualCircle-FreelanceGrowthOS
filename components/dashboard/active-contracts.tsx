import Link from "next/link";
import { FileSignature } from "lucide-react";
import type { ContractStatus, DashboardOverview } from "@/lib/dashboard";
import { formatMoney } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const STATUS: Record<ContractStatus, { label: string; tone: "neutral" | "blue" | "amber" | "green" | "violet" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "blue" },
  viewed: { label: "Opened", tone: "violet" },
  partially_signed: { label: "Awaiting signature", tone: "amber" },
  signed: { label: "Signed", tone: "green" },
};

export function ActiveContracts({ contracts, wide }: { contracts: DashboardOverview["contracts"]; wide: boolean }) {
  return (
    <Card className={wide ? "lg:col-span-3" : "lg:col-span-2"}>
      <CardHeader>
        <CardTitle>Active contracts</CardTitle>
        <Link href="/dashboard/contracts" className="text-sm font-medium text-brand-700 hover:underline">View all</Link>
      </CardHeader>
      <CardContent>
        {contracts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-neutral-500">
            <FileSignature className="size-8 text-neutral-300" aria-hidden />
            No active contracts yet. <Link href="/dashboard/contracts/new" className="font-medium underline">Make one</Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wide text-neutral-500">
                  <th className="py-2 pr-4 font-medium">Contract</th>
                  <th className="py-2 pr-4 font-medium">Client</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 text-right font-medium">Deposit</th>
                  <th className="py-2 font-medium">Last activity</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => (
                  <tr key={c.id} className="border-b border-neutral-100 last:border-0">
                    <td className="py-3 pr-4">
                      <Link href={`/dashboard/contracts/${c.id}`} className="font-medium hover:underline">{c.title}</Link>
                    </td>
                    <td className="py-3 pr-4 text-neutral-600">{c.counterparty ?? "—"}</td>
                    <td className="py-3 pr-4"><Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge></td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {c.deposit_amount_cents > 0 ? formatMoney(c.deposit_amount_cents, c.currency) : "—"}
                      {c.deposit_paid_at && <span className="ml-1 text-xs text-emerald-700">paid</span>}
                    </td>
                    <td className="py-3 text-neutral-500">
                      {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(c.updated_at))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
