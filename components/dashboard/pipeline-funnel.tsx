import { Filter } from "lucide-react";
import type { DashboardOverview, LeadStage } from "@/lib/dashboard";
import { formatMoney, formatNumber } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const STAGES: { key: LeadStage; label: string }[] = [
  { key: "new", label: "New lead" },
  { key: "contacted", label: "Contacted" },
  { key: "replied", label: "Replied" },
  { key: "discovery_call", label: "Discovery call" },
  { key: "proposal_sent", label: "Proposal sent" },
  { key: "closed_won", label: "Closed won" },
];

/** Single-series magnitude → one hue, bars anchored at the baseline, values in text ink. */
export function PipelineFunnel({ pipeline, valueCents }: { pipeline: DashboardOverview["pipeline"]; valueCents: number }) {
  const counts = STAGES.map((s) => ({ ...s, n: pipeline[s.key] ?? 0 }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const won = pipeline.closed_won ?? 0;
  const lost = pipeline.closed_lost ?? 0;
  const winRate = won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null;

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div>
          <CardTitle>Pipeline by stage</CardTitle>
          <p className="mt-1 text-xs text-neutral-500">
            {formatMoney(valueCents)} in open deals{winRate != null && ` · ${winRate}% win rate (${won} won / ${lost} lost)`}
          </p>
        </div>
        <Filter className="size-4 text-neutral-500" aria-hidden />
      </CardHeader>
      <CardContent>
        <ul className="space-y-2.5">
          {counts.map((c) => (
            <li key={c.key} className="group grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-sm" title={`${c.label}: ${c.n} leads`}>
              <span className="text-neutral-600">{c.label}</span>
              <span className="h-5 rounded-r bg-neutral-100">
                <span className="block h-full rounded-r-[4px] bg-navy-900 transition-opacity group-hover:opacity-80"
                      style={{ width: `${(c.n / max) * 100}%`, minWidth: c.n > 0 ? 4 : 0 }} />
              </span>
              <span className="text-right font-medium tabular-nums">{formatNumber(c.n)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
