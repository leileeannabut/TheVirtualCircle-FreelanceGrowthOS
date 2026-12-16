import { Gauge } from "lucide-react";
import Link from "next/link";
import type { DashboardOverview } from "@/lib/dashboard";
import { formatNumber } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export function UsageMeters({ usage, plan, activeCampaigns, activeContracts }: {
  usage: DashboardOverview["usage"]; plan: DashboardOverview["plan"]; activeCampaigns: number; activeContracts: number;
}) {
  const rows = [
    { label: "Emails sent", used: usage?.emails_sent ?? 0, max: usage?.email_quota ?? plan.emails_monthly },
    { label: "AI generations", used: usage?.ai_generations_used ?? 0, max: usage?.ai_quota ?? plan.ai_generations_monthly },
    { label: "Active campaigns", used: activeCampaigns, max: plan.active_campaigns_limit },
    { label: "Active contracts", used: activeContracts, max: plan.active_contracts_limit },
  ];
  const nearLimit = rows.some((r) => r.max != null && r.used / r.max >= 0.8);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan usage this period</CardTitle>
        <Gauge className="size-4 text-neutral-500" aria-hidden />
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.map((r) => (
          <div key={r.label} className="space-y-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-neutral-600">{r.label}</span>
              <span className="tabular-nums text-neutral-900">
                {formatNumber(r.used)} <span className="text-neutral-500">/ {r.max == null ? "Unlimited" : formatNumber(r.max)}</span>
              </span>
            </div>
            <Progress value={r.used} max={r.max} label={r.label} />
          </div>
        ))}
        {nearLimit && plan.tier !== "agency" && (
          <Link href="/dashboard/billing" className="block text-sm font-medium text-brand-700 hover:underline">
            You&apos;re close to a limit — compare plans →
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
