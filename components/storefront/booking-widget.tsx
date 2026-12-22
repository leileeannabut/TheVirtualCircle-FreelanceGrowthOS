"use client";

import {
  createContext, useActionState, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition,
  type InputHTMLAttributes, type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { bookDiscoveryCall, getAvailableSlots, type BookingState, type Slot } from "@/app/[slug]/actions";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type BookingCtx = { open: (packageId?: string) => void; enabled: boolean };
const Ctx = createContext<BookingCtx | null>(null);

export function useBooking() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useBooking must be used inside <BookingProvider>");
  return ctx;
}

/** Any button on the storefront can open the scheduler (optionally pre-selecting a package). */
export function BookCallButton({ packageId, variant = "accent", ...props }: ButtonProps & { packageId?: string }) {
  const { open, enabled } = useBooking();
  if (!enabled) return null;
  return <Button variant={variant} onClick={() => open(packageId)} {...props} />;
}

interface ProviderProps {
  storefrontId: string;
  displayName: string;
  durationMin: number;
  timezone: string;
  enabled: boolean;
  packages: { id: string; name: string }[];
  /** Set when the scheduler runs inside a funnel step: attributes the booking and advances the funnel. */
  funnel?: { stepId: string; variantId: string; nextHref: string | null };
  children: ReactNode;
}

export function BookingProvider({ children, ...cfg }: ProviderProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [packageId, setPackageId] = useState<string | undefined>();
  const [session, setSession] = useState(0); // remount the panel each time it opens → fresh state

  const open = useCallback((pkg?: string) => {
    setPackageId(pkg);
    setSession((s) => s + 1);
    dialogRef.current?.showModal();
  }, []);

  const value = useMemo(() => ({ open, enabled: cfg.enabled }), [open, cfg.enabled]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <dialog
        ref={dialogRef}
        aria-label={`Book a discovery call with ${cfg.displayName}`}
        className="m-auto w-[min(100vw-2rem,40rem)] rounded-2xl p-0 shadow-2xl backdrop:bg-black/50"
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
      >
        {session > 0 && (
          <BookingPanel key={session} {...cfg} packageId={packageId} onClose={() => dialogRef.current?.close()} />
        )}
      </dialog>
    </Ctx.Provider>
  );
}

function BookingPanel({ storefrontId, displayName, durationMin, packages, packageId, funnel, onClose }:
  Omit<ProviderProps, "children" | "enabled" | "timezone"> & { packageId?: string; onClose: () => void }) {
  const visitorTz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [weekOffset, setWeekOffset] = useState(0);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [isLoading, startLoading] = useTransition();
  const [state, formAction, isSubmitting] = useActionState<BookingState, FormData>(bookDiscoveryCall, { status: "idle" });

  useEffect(() => {
    const from = new Date(Date.now() + weekOffset * 7 * 86_400_000).toISOString().slice(0, 10);
    startLoading(async () => {
      try {
        const s = await getAvailableSlots({ storefrontId, from, days: 7 });
        setSlots(s);
        setLoadError(false);
        setSelectedDay(s[0] ? dayKey(s[0].start, visitorTz) : null);
      } catch {
        setLoadError(true);
      }
    });
  }, [storefrontId, weekOffset, visitorTz]);

  // A taken-slot error should send the visitor back to the time picker.
  useEffect(() => {
    if (state.status === "error" && !state.fieldErrors) setSelected(null);
  }, [state]);

  const byDay = useMemo(() => {
    const map = new Map<string, Slot[]>();
    for (const s of slots ?? []) {
      const k = dayKey(s.start, visitorTz);
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return map;
  }, [slots, visitorTz]);

  const pkgName = packages.find((p) => p.id === packageId)?.name ?? "";

  // Inside a funnel, a confirmed booking moves the visitor on to the confirmation step.
  const router = useRouter();
  useEffect(() => {
    if (state.status === "success" && funnel?.nextHref) {
      const t = setTimeout(() => router.push(funnel.nextHref!), 1200);
      return () => clearTimeout(t);
    }
  }, [state.status, funnel?.nextHref, router]);

  return (
    <div className="flex max-h-[85vh] flex-col">
      <header className="flex items-start justify-between gap-4 border-b border-neutral-200 p-5">
        <div>
          <h2 className="text-lg font-semibold">Discovery call with {displayName}</h2>
          <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-neutral-500">
            <CalendarDays className="size-4" aria-hidden /> {durationMin} min · times in {visitorTz.replace(/_/g, " ")}
          </p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-neutral-500 hover:bg-neutral-100">
          <X className="size-5" />
        </button>
      </header>

      <div className="overflow-y-auto p-5">
        {state.status === "success" ? (
          <div className="py-10 text-center">
            <CheckCircle2 className="mx-auto size-12 text-[var(--accent-text)]" aria-hidden />
            <h3 className="mt-4 text-xl font-semibold">You&apos;re booked!</h3>
            <p className="mt-2 text-neutral-600">
              {formatSlot(state.startsAt, visitorTz)}. Please add it to your calendar; {displayName} has your details.
            </p>
            <Button variant="accent" className="mt-6" onClick={onClose}>Done</Button>
          </div>
        ) : selected ? (
          <form action={formAction} className="space-y-4">
            <button type="button" onClick={() => setSelected(null)}
                    className="inline-flex items-center gap-1 text-sm text-neutral-600 hover:text-neutral-900">
              <ChevronLeft className="size-4" /> {formatSlot(selected.start, visitorTz)}
            </button>
            <input type="hidden" name="storefrontId" value={storefrontId} />
            <input type="hidden" name="startsAt" value={selected.start} />
            <input type="hidden" name="packageName" value={pkgName} />
            {funnel && <input type="hidden" name="funnelStepId" value={funnel.stepId} />}
            {funnel && <input type="hidden" name="funnelVariantId" value={funnel.variantId} />}
            {/* honeypot */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden defaultValue="" />
            <Field label="Your name" name="name" autoComplete="name" required errors={fieldErrors(state, "name")} />
            <Field label="Work email" name="email" type="email" autoComplete="email" required errors={fieldErrors(state, "email")} />
            <Field label="Company" name="company" autoComplete="organization" errors={fieldErrors(state, "company")} />
            <label className="block text-sm">
              <span className="font-medium">What would you like help with?</span>
              <textarea name="notes" rows={3} maxLength={2000}
                        className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 focus:border-[var(--accent)] focus:outline-none" />
            </label>
            {state.status === "error" && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
            <Button type="submit" variant="accent" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="size-4 animate-spin" />} Confirm booking
            </Button>
          </form>
        ) : (
          <>
            {state.status === "error" && <p role="alert" className="mb-4 text-sm text-red-600">{state.message}</p>}
            <div className="mb-4 flex items-center justify-between">
              <Button variant="ghost" size="sm" disabled={weekOffset === 0 || isLoading} onClick={() => setWeekOffset((w) => w - 1)}>
                <ChevronLeft className="size-4" /> Earlier
              </Button>
              <Button variant="ghost" size="sm" disabled={weekOffset >= 2 || isLoading} onClick={() => setWeekOffset((w) => w + 1)}>
                Later <ChevronRight className="size-4" />
              </Button>
            </div>

            {isLoading || slots === null ? (
              <div className="flex justify-center py-12"><Loader2 className="size-6 animate-spin text-neutral-500" /></div>
            ) : loadError ? (
              <p className="py-12 text-center text-neutral-500">Couldn&apos;t load availability. Please try again.</p>
            ) : byDay.size === 0 ? (
              <p className="py-12 text-center text-neutral-500">No open times this week — try later dates.</p>
            ) : (
              <>
                <div role="tablist" aria-label="Choose a day" className="flex gap-2 overflow-x-auto pb-2">
                  {[...byDay.keys()].map((d) => (
                    <button key={d} role="tab" aria-selected={d === selectedDay} onClick={() => setSelectedDay(d)}
                            className={cn("shrink-0 rounded-xl border px-4 py-2 text-sm",
                                          d === selectedDay ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                                                            : "border-neutral-200 hover:border-neutral-400")}>
                      {d}
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {(byDay.get(selectedDay ?? "") ?? []).map((s) => (
                    <button key={s.start} onClick={() => setSelected(s)}
                            className="rounded-lg border border-neutral-200 py-2 text-sm font-medium hover:border-[var(--accent)] hover:text-[var(--accent-text)]">
                      {new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: visitorTz }).format(new Date(s.start))}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Field({ label, errors, ...input }: { label: string; errors?: string[] } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input {...input} aria-invalid={!!errors?.length}
             className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 focus:border-[var(--accent)] focus:outline-none aria-[invalid=true]:border-red-500" />
      {errors?.[0] && <span className="mt-1 block text-xs text-red-600">{errors[0]}</span>}
    </label>
  );
}

function fieldErrors(state: BookingState, key: string) {
  return state.status === "error" ? state.fieldErrors?.[key] : undefined;
}

function dayKey(iso: string, tz: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: tz }).format(new Date(iso));
}

function formatSlot(iso: string, tz: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz,
  }).format(new Date(iso));
}
