import Image from "next/image";
import { MapPin } from "lucide-react";
import type { PublicStorefront } from "@/lib/storefront";
import { storagePublicUrl } from "@/lib/utils";
import { BookCallButton } from "./booking-widget";

export function StorefrontHero({ sf }: { sf: PublicStorefront }) {
  const headshot = storagePublicUrl(sf.headshot_path);
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="absolute inset-x-0 top-0 h-72 bg-[var(--accent)] opacity-[0.06]" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 md:grid-cols-[1.4fr_1fr] md:py-28">
        <div>
          <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-[var(--accent-text)]">{sf.display_name}</p>
          <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl [font-family:var(--font-heading)]">
            {sf.headline}
          </h1>
          {sf.value_proposition && (
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-neutral-600">{sf.value_proposition}</p>
          )}
          <div className="mt-8 flex flex-wrap items-center gap-4">
            {sf.booking_enabled && <BookCallButton size="lg">Book a free discovery call</BookCallButton>}
            {sf.packages.length > 0 && (
              <a href="#packages" className="text-sm font-medium text-neutral-700 underline-offset-4 hover:underline">
                See packages &amp; pricing
              </a>
            )}
          </div>
          {sf.location && (
            <p className="mt-6 inline-flex items-center gap-1.5 text-sm text-neutral-500">
              <MapPin className="size-4" aria-hidden /> {sf.location}
            </p>
          )}
        </div>
        {headshot && (
          <div className="relative mx-auto aspect-square w-64 sm:w-80">
            <div aria-hidden className="absolute -inset-3 rounded-full bg-[var(--accent)] opacity-20 blur-2xl" />
            <Image src={headshot} alt={`Photo of ${sf.display_name}`} fill priority sizes="320px"
                   className="rounded-full border-4 border-white object-cover shadow-xl" />
          </div>
        )}
      </div>
      {sf.bio && (
        <div className="mx-auto max-w-3xl px-6 pb-8 text-center text-neutral-600">
          <p className="whitespace-pre-line leading-relaxed">{sf.bio}</p>
        </div>
      )}
    </section>
  );
}
