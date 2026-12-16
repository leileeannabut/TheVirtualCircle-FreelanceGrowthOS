import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import type { PublicStorefront } from "@/lib/storefront";
import { storagePublicUrl } from "@/lib/utils";
import { SectionShell } from "./section-shell";

export function PortfolioSection({ items, heading }: { items: PublicStorefront["portfolio"]; heading: string | null }) {
  return (
    <SectionShell id="work" eyebrow="Case studies" heading={heading ?? "Results for clients like you"}>
      <div className="grid gap-6 md:grid-cols-2">
        {items.map((it) => {
          const img = storagePublicUrl(it.image_path);
          return (
            <article key={it.id} className="overflow-hidden rounded-2xl border border-neutral-200">
              {img && (
                <div className="relative aspect-[16/9] bg-neutral-100">
                  <Image src={img} alt="" fill sizes="(min-width: 768px) 50vw, 100vw" className="object-cover" />
                </div>
              )}
              <div className="p-6">
                {it.client_label && <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{it.client_label}</p>}
                <h3 className="mt-1 text-lg font-semibold">{it.title}</h3>
                {it.outcome_metric && <p className="mt-2 text-2xl font-bold text-[var(--accent-text)]">{it.outcome_metric}</p>}
                <p className="mt-3 text-sm leading-relaxed text-neutral-600">{it.summary}</p>
                {it.url && (
                  <a href={it.url} target="_blank" rel="noopener noreferrer nofollow"
                     className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-[var(--accent-text)] hover:underline">
                    View project <ArrowUpRight className="size-4" aria-hidden />
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </SectionShell>
  );
}
