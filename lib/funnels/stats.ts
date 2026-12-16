export interface StepStats {
  step_id: string; slug: string; name: string; kind: string; position: number;
  visitors: number; submits: number; bookings: number;
  variants: { variant_id: string; label: string; weight: number; is_active: boolean; visitors: number; converted: number }[];
}

/**
 * Two-proportion z-test between the two leading variants. We only call a winner at
 * 95% confidence with ≥ 50 visitors per arm, so VAs don't stop tests on noise.
 */
export function abVerdict(variants: StepStats["variants"]) {
  const live = variants.filter((v) => v.is_active);
  if (live.length < 2) return null;
  const [a, b] = [...live].sort((x, y) => rate(y) - rate(x)) as [StepStats["variants"][number], StepStats["variants"][number]];
  if (a.visitors < 50 || b.visitors < 50) return { status: "collecting" as const, leader: a };
  const p = (a.converted + b.converted) / (a.visitors + b.visitors);
  const se = Math.sqrt(p * (1 - p) * (1 / a.visitors + 1 / b.visitors));
  const z = se === 0 ? 0 : (rate(a) - rate(b)) / se;
  return { status: Math.abs(z) >= 1.96 ? ("winner" as const) : ("no_difference_yet" as const), leader: a, lift: rate(b) ? rate(a) / rate(b) - 1 : null };
}

export function rate(v: { visitors: number; converted: number }) {
  return v.visitors ? v.converted / v.visitors : 0;
}

/** A step "converts" when the visitor submits, books, or (for content steps) reaches the next step. */
export function stepConversion(step: StepStats, next: StepStats | undefined) {
  if (!step.visitors) return null;
  const done = step.kind === "booking" ? step.bookings : ["optin", "application"].includes(step.kind) ? step.submits : next?.visitors ?? 0;
  return Math.min(1, done / step.visitors);
}
