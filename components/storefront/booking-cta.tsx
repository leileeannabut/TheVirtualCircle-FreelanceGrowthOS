import { CalendarCheck } from "lucide-react";
import { BookCallButton } from "./booking-widget";

export function BookingCta({ name, heading }: { name: string; heading: string | null }) {
  return (
    <section id="book" className="py-20">
      <div className="mx-auto max-w-4xl px-6">
        <div className="rounded-3xl bg-[var(--accent)] px-8 py-14 text-center text-[var(--accent-fg)]">
          <CalendarCheck className="mx-auto size-10" aria-hidden />
          <h2 className="mt-4 text-3xl font-bold [font-family:var(--font-heading)]">
            {heading ?? "Let's see if we're a good fit"}
          </h2>
          <p className="mx-auto mt-3 max-w-xl opacity-90">
            Book a free, no-pressure discovery call with {name.split(" ")[0]} to talk through what you need off your plate.
          </p>
          <BookCallButton size="lg" variant="default" className="mt-8 bg-white text-neutral-900 hover:bg-neutral-100">
            Pick a time
          </BookCallButton>
        </div>
      </div>
    </section>
  );
}
