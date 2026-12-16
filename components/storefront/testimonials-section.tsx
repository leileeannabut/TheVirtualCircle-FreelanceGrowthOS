import Image from "next/image";
import { Star } from "lucide-react";
import type { PublicStorefront } from "@/lib/storefront";
import { storagePublicUrl } from "@/lib/utils";
import { SectionShell } from "./section-shell";

export function TestimonialsSection({ items, heading }: { items: PublicStorefront["testimonials"]; heading: string | null }) {
  return (
    <SectionShell id="testimonials" eyebrow="Kind words" heading={heading ?? "What clients say"}>
      <div className="columns-1 gap-6 md:columns-2 lg:columns-3">
        {items.map((t) => {
          const avatar = storagePublicUrl(t.avatar_path);
          return (
            <figure key={t.id} className="mb-6 break-inside-avoid rounded-2xl border border-neutral-200 bg-neutral-50 p-6">
              {t.rating && (
                <div className="mb-3 flex gap-0.5" aria-label={`${t.rating} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} aria-hidden className={i < t.rating! ? "size-4 fill-[var(--accent)] text-[var(--accent-text)]" : "size-4 text-neutral-300"} />
                  ))}
                </div>
              )}
              <blockquote className="leading-relaxed text-neutral-700">&ldquo;{t.quote}&rdquo;</blockquote>
              <figcaption className="mt-4 flex items-center gap-3">
                {avatar && <Image src={avatar} alt="" width={40} height={40} className="size-10 rounded-full object-cover" />}
                <div className="text-sm">
                  <div className="font-semibold">{t.author_name}</div>
                  {(t.author_title || t.company) && (
                    <div className="text-neutral-500">{[t.author_title, t.company].filter(Boolean).join(", ")}</div>
                  )}
                </div>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </SectionShell>
  );
}
