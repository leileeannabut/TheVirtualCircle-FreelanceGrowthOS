import { Check } from "lucide-react";
import type { PublicStorefront } from "@/lib/storefront";
import { cn, formatMoney } from "@/lib/utils";
import { BookCallButton } from "./booking-widget";
import { SectionShell } from "./section-shell";

const cadence: Record<PublicStorefront["packages"][number]["billing"], string> = {
  monthly_retainer: "/month", hourly: "/hour", one_time: "",
};

export function PackagesSection({ packages, heading }: { packages: PublicStorefront["packages"]; heading: string | null }) {
  return (
    <SectionShell id="packages" eyebrow="Services" heading={heading ?? "Simple, productized packages"}>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {packages.map((p) => (
          <article key={p.id}
            className={cn("relative flex flex-col rounded-2xl border p-6",
                          p.is_featured ? "border-[var(--accent)] shadow-lg ring-1 ring-[var(--accent)]" : "border-neutral-200")}>
            {p.is_featured && (
              <span className="absolute -top-3 left-6 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-fg)]">
                Most popular
              </span>
            )}
            <h3 className="text-lg font-semibold">{p.name}</h3>
            {p.hours_per_month && <p className="mt-1 text-sm text-neutral-500">{Number(p.hours_per_month)} hours / month</p>}
            <p className="mt-4">
              <span className="text-3xl font-bold">{formatMoney(p.price_cents, p.currency)}</span>
              <span className="text-neutral-500">{cadence[p.billing]}</span>
            </p>
            {p.description && <p className="mt-4 text-sm leading-relaxed text-neutral-600">{p.description}</p>}
            <ul className="mt-6 flex-1 space-y-2 text-sm">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent-text)]" aria-hidden /> {f}
                </li>
              ))}
            </ul>
            <BookCallButton packageId={p.id} variant={p.is_featured ? "accent" : "outline"} className="mt-8 w-full">
              Get started
            </BookCallButton>
          </article>
        ))}
      </div>
    </SectionShell>
  );
}
