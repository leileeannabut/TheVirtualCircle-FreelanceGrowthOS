import { Coins, Droplets } from "lucide-react";
import type { DashboardOverview } from "@/lib/dashboard";
import { TOPUP_PACK } from "@/lib/plans";
import { formatMoney, formatNumber } from "@/lib/utils";
import { buyCreditTopUp } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

export function CreditBalanceCard({ credits, usage, drips }: Pick<DashboardOverview, "credits" | "usage" | "drips">) {
  const monthly = credits?.monthly ?? 0;
  const rollover = credits?.rollover ?? 0;
  const quota = usage?.lead_quota ?? 0;
  const released = drips?.released ?? 0;

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>Lead credits</CardTitle>
        <Coins className="size-4 text-neutral-500" aria-hidden />
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          <div>
            <div className="text-4xl font-semibold tabular-nums">{formatNumber(monthly + rollover)}</div>
            <div className="text-xs text-neutral-500">available to reveal</div>
          </div>
          <dl className="flex gap-6 text-sm">
            <div><dt className="text-neutral-500">This month</dt><dd className="font-medium tabular-nums">{formatNumber(monthly)}</dd></div>
            <div><dt className="text-neutral-500">Rollover (never expire)</dt><dd className="font-medium tabular-nums">{formatNumber(rollover)}</dd></div>
          </dl>
        </div>

        {usage && (
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-neutral-500">
              <span>{formatNumber(released)} of {formatNumber(quota)} monthly credits released</span>
              <span className="tabular-nums">{formatNumber(usage.leads_used)} used</span>
            </div>
            <Progress value={released} max={quota} label="Monthly credits released" barClassName="bg-navy-900" />
            {drips?.next_release_at && drips.next_amount != null && (
              <p className="inline-flex items-center gap-1.5 text-xs text-neutral-500">
                <Droplets className="size-3.5" aria-hidden />
                Next drop: <strong className="font-medium text-neutral-700">+{drips.next_amount}</strong> on{" "}
                {new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(new Date(drips.next_release_at))}
              </p>
            )}
          </div>
        )}

        <form action={buyCreditTopUp} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-neutral-50 p-3">
          <p className="text-sm text-neutral-600">
            Need more now? <strong className="font-medium text-neutral-900">{TOPUP_PACK.credits} credits</strong> that never expire.
          </p>
          <Button type="submit" size="sm">Buy for {formatMoney(TOPUP_PACK.priceCents)}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
