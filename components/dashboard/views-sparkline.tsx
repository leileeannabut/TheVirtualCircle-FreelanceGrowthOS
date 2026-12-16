import { Eye } from "lucide-react";
import type { DashboardOverview } from "@/lib/dashboard";
import { formatNumber } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Daily storefront views, last 30 days. One series, no legend; per-bar hover via <title>. */
export function ViewsSparkline({ views, daily }: { views: DashboardOverview["views"]; daily: DashboardOverview["views_daily"] }) {
  const delta = views.prev30 > 0 ? ((views.last30 - views.prev30) / views.prev30) * 100 : null;
  const max = Math.max(1, ...daily.map((d) => d.views));
  const W = 300, H = 64, gap = 2;
  const barW = (W - gap * (daily.length - 1)) / Math.max(1, daily.length);
  const fmtDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Storefront views · last 30 days</CardTitle>
        <Eye className="size-4 text-neutral-500" aria-hidden />
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums">{formatNumber(views.last30)}</span>
          {delta != null && (
            <span className={delta >= 0 ? "text-xs font-medium text-emerald-700" : "text-xs font-medium text-red-700"}>
              {delta >= 0 ? "+" : ""}{Math.round(delta)}% vs prior 30 days
            </span>
          )}
        </div>
        <p className="text-xs text-neutral-500">{formatNumber(views.from_outreach)} from outreach email clicks</p>
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 h-16 w-full" role="img"
             aria-label={`Daily storefront views over the last 30 days, peak ${max}`}>
          {daily.map((d, i) => {
            const h = Math.max(d.views > 0 ? 2 : 1, (d.views / max) * H);
            return (
              <rect key={d.day} x={i * (barW + gap)} y={H - h} width={barW} height={h} rx={Math.min(2, barW / 2)}
                    className={d.views > 0 ? "fill-navy-700 hover:fill-navy-900" : "fill-neutral-200"}>
                <title>{`${fmtDay.format(new Date(d.day))}: ${d.views} views`}</title>
              </rect>
            );
          })}
        </svg>
        <div className="mt-1 flex justify-between text-[11px] text-neutral-500">
          <span>{daily[0] ? fmtDay.format(new Date(daily[0].day)) : ""}</span>
          <span>Today</span>
        </div>
      </CardContent>
    </Card>
  );
}
