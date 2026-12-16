import type { StepStats } from "@/lib/funnels/stats";
import { stepConversion } from "@/lib/funnels/stats";
import { formatNumber } from "@/lib/utils";

/**
 * Unique visitors per step along the main path. One series → one hue; bars anchored
 * at the left baseline; values and drop-off in text ink; per-bar hover via <title>.
 */
export function FunnelChart({ steps }: { steps: StepStats[] }) {
  const max = Math.max(1, ...steps.map((s) => s.visitors));
  return (
    <ol className="space-y-3" aria-label="Unique visitors per funnel step, last 30 days">
      {steps.map((s, i) => {
        const conv = stepConversion(s, steps[i + 1]);
        return (
          <li key={s.step_id} className="grid grid-cols-[9rem_1fr_9rem] items-center gap-3 text-sm">
            <span className="truncate text-neutral-700">{i + 1}. {s.name}</span>
            <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="h-6 w-full" role="img"
                 aria-label={`${s.name}: ${s.visitors} visitors`}>
              <rect x="0" y="0" width="100" height="10" className="fill-neutral-100" rx="1" />
              <rect x="0" y="0" width={Math.max(s.visitors ? 0.8 : 0, (s.visitors / max) * 100)} height="10" rx="1" className="fill-navy-700">
                <title>{`${s.name}: ${formatNumber(s.visitors)} unique visitors`}</title>
              </rect>
            </svg>
            <span className="text-right tabular-nums">
              <span className="font-medium">{formatNumber(s.visitors)}</span>
              {conv != null && <span className="ml-2 text-xs text-neutral-500">{Math.round(conv * 100)}% convert</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
