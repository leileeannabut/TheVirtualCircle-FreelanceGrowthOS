/* eslint-disable @next/next/no-img-element -- small static brand asset; no optimisation needed */
import { cn } from "@/lib/utils";

/**
 * The Virtual Circle brand: the gold globe mark with the wordmark set in type.
 * Platform surfaces only (dashboard, marketing, auth, emails, the Starter "Powered by" badge).
 * Never rendered on a VA's storefront or funnel chrome: those are white-label and use the
 * VA's own monogram (app/[slug]/icon.tsx). Assets live in /public/brand.
 */
export const BRAND = {
  name: "The Virtual Circle",
  colors: { navy: "#0D1B2A", navySoft: "#1B263B", gold: "#C5A059", goldLight: "#E0A96D", canvas: "#F8F9FA", ink: "#24292F" },
} as const;

type Tone = "color" | "white";

/** Mark + wordmark. `tone="white"` is for dark (navy) backgrounds. */
export function Logo({ tone = "color", className }: { tone?: Tone; className?: string }) {
  return (
    <span className={cn("inline-flex h-7 items-center gap-2", className)} role="img" aria-label={BRAND.name}>
      <img src="/brand/tvc-mark.png" alt="" width={160} height={160} className="aspect-square h-full w-auto rounded-full" />
      <span aria-hidden className={cn("font-[family-name:var(--font-display)] text-[1.05em] leading-none font-bold tracking-tight whitespace-nowrap",
                                      tone === "white" ? "text-white" : "text-navy-900")}>
        The Virtual Circle
      </span>
    </span>
  );
}

export function LogoMark({ className, decorative }: { tone?: Tone | "mono"; className?: string; decorative?: boolean }) {
  return <img src="/brand/tvc-mark.png" alt={decorative ? "" : BRAND.name} aria-hidden={decorative || undefined}
              width={160} height={160} className={cn("size-6 rounded-full", className)} />;
}
