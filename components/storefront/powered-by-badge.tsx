import { appUrl } from "@/lib/hosts";
import { LogoMark } from "@/components/brand/logo";

/** Starter-tier viral loop. Referral attribution via ?ref=<slug> on signup. */
export function PoweredByBadge({ referrerSlug }: { referrerSlug: string }) {
  // Lands on signup with the referring storefront attached (stored on the new workspace).
  const href = appUrl(`/signup?ref=${encodeURIComponent(referrerSlug)}&utm_source=storefront_badge`);
  return (
    <a href={href} target="_blank" rel="noopener"
       className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-500 transition hover:border-neutral-300 hover:text-neutral-700">
      <LogoMark decorative className="size-4" />
      Powered by <span className="font-semibold">The Virtual Circle</span>
    </a>
  );
}
