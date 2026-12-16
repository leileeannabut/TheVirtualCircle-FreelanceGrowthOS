import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({ title, value, icon: Icon, hint, delta }: {
  title: string; value: string; icon: LucideIcon; hint?: string; delta?: number | null;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <Icon className="size-4 text-neutral-500" aria-hidden />
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
          {delta != null && Number.isFinite(delta) && (
            <span className={cn("inline-flex items-center gap-0.5 font-medium", delta >= 0 ? "text-emerald-700" : "text-red-700")}>
              {delta >= 0 ? <TrendingUp className="size-3" aria-hidden /> : <TrendingDown className="size-3" aria-hidden />}
              {delta >= 0 ? "+" : ""}{Math.round(delta)}%
            </span>
          )}
          {hint}
        </div>
      </CardContent>
    </Card>
  );
}
