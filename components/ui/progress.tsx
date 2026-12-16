import { cn } from "@/lib/utils";

/** Accessible meter. `value` null = unlimited (renders a full, muted track). */
export function Progress({ value, max, label, className, barClassName }: {
  value: number; max: number | null; label: string; className?: string; barClassName?: string;
}) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 100;
  return (
    <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max ?? undefined}
         className={cn("h-2 w-full overflow-hidden rounded-full bg-neutral-100", className)}>
      <div className={cn("h-full rounded-full transition-all",
                         max === null ? "bg-neutral-300" : pct >= 90 ? "bg-amber-500" : "bg-neutral-900", barClassName)}
           style={{ width: `${pct}%` }} />
    </div>
  );
}
