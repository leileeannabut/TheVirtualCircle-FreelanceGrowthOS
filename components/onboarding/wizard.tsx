"use client";

import { useActionState, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, Sparkles } from "lucide-react";
import { finishOnboarding, type OnboardingState } from "@/app/onboarding/actions";
import { COMPANY_SIZES, INDUSTRIES, NICHES, SKILLS } from "@/lib/onboarding/questions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Tool = { slug: string; name: string; category: string };

const STEPS = [
  { title: "What should clients call you?", hint: "This becomes your storefront name and link." },
  { title: "What's your specialty?", hint: "Pick the one that fits best. You can niche down later." },
  { title: "What are you best at?", hint: "Choose up to 8. These become your service features." },
  { title: "Which tools do you know well?", hint: "Shown as a badge grid on your storefront." },
  { title: "How do you charge?", hint: "We'll build three packages around these numbers." },
  { title: "Who do you want to work with?", hint: "Used to write your page and your first outreach email." },
  { title: "A little about your experience", hint: "Real results make your storefront far more convincing." },
] as const;

export function OnboardingWizard({ tools, defaultName, aiEnabled }: { tools: Tool[]; defaultName: string; aiEnabled: boolean }) {
  const [step, setStep] = useState(0);
  const [a, setA] = useState({
    displayName: defaultName, location: "", niche: "", nicheOther: "", skills: [] as string[], tools: [] as string[],
    hourlyRate: 30, retainerFrom: 400, industries: [] as string[], companySize: "small",
    yearsExperience: 2, standoutResult: "", timezone: "UTC",
  });
  const [state, action, pending] = useActionState<OnboardingState, FormData>(finishOnboarding, { status: "idle" });

  useEffect(() => { setA((x) => ({ ...x, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })); }, []);
  useEffect(() => { if (state.status === "error" && state.step != null) setStep(state.step); }, [state]);

  const set = <K extends keyof typeof a>(k: K, v: (typeof a)[K]) => setA((x) => ({ ...x, [k]: v }));
  const toggle = (k: "skills" | "tools" | "industries", v: string, max: number) =>
    setA((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((s) => s !== v) : x[k].length >= max ? x[k] : [...x[k], v] }));

  const canContinue = [
    a.displayName.trim().length >= 2,
    a.niche !== "" && (a.niche !== "other" || a.nicheOther.trim().length > 1),
    a.skills.length > 0,
    true,
    a.hourlyRate >= 5 && a.retainerFrom >= 50,
    a.industries.length > 0,
    true,
  ][step];

  const toolGroups = useMemo(() => {
    const m = new Map<string, Tool[]>();
    for (const t of tools) m.set(t.category, [...(m.get(t.category) ?? []), t]);
    return [...m.entries()];
  }, [tools]);

  if (pending) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center" role="status">
        <div className="relative mx-auto grid size-16 place-items-center rounded-2xl bg-navy-900 text-white">
          <Sparkles className="size-7" aria-hidden /><Loader2 className="absolute -right-2 -bottom-2 size-6 animate-spin text-brand-700" />
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">Building your storefront…</h1>
        <p className="mt-2 text-neutral-600">
          {aiEnabled ? "Writing your headline, bio, three packages and a draft outreach email. This takes about 15 seconds."
                     : "Setting up your headline, bio, three packages and a draft outreach email."}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="mb-8">
        <div className="flex justify-between text-xs font-medium text-neutral-500">
          <span>Step {step + 1} of {STEPS.length}</span><span>About 5 minutes</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-neutral-200" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
          <div className="h-full rounded-full bg-navy-900 transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">{STEPS[step]!.title}</h1>
        <p className="mt-1 text-sm text-neutral-500">{STEPS[step]!.hint}</p>

        <div className="mt-6">
          {step === 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Text label="Your name or business name" value={a.displayName} onChange={(v) => set("displayName", v)} placeholder="Jane Doe" autoFocus />
              <Text label="Location (optional)" value={a.location} onChange={(v) => set("location", v)} placeholder="Austin, TX · works remotely" />
            </div>
          )}
          {step === 1 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {NICHES.map((n) => (
                <Choice key={n.value} selected={a.niche === n.value} onClick={() => set("niche", n.value)}>{n.label}</Choice>
              ))}
              {a.niche === "other" && (
                <div className="sm:col-span-2"><Text label="Describe your specialty" value={a.nicheOther} onChange={(v) => set("nicheOther", v)} placeholder="Podcast production" autoFocus /></div>
              )}
            </div>
          )}
          {step === 2 && (
            <Chips options={SKILLS} selected={a.skills} onToggle={(v) => toggle("skills", v, 8)} max={8} />
          )}
          {step === 3 && (
            <div className="space-y-4">
              {toolGroups.map(([cat, list]) => (
                <div key={cat}>
                  <div className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">{cat}</div>
                  <Chips options={list.map((t) => t.slug)} labels={Object.fromEntries(list.map((t) => [t.slug, t.name]))}
                         selected={a.tools} onToggle={(v) => toggle("tools", v, 15)} max={15} />
                </div>
              ))}
            </div>
          )}
          {step === 4 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Money label="Hourly rate" suffix="/hour" value={a.hourlyRate} onChange={(v) => set("hourlyRate", v)} />
              <Money label="Smallest monthly retainer" suffix="/month" value={a.retainerFrom} onChange={(v) => set("retainerFrom", v)} />
              <p className="text-xs text-neutral-500 sm:col-span-2">Prices are in USD. You can edit every package before publishing.</p>
            </div>
          )}
          {step === 5 && (
            <div className="space-y-5">
              <Chips options={INDUSTRIES} selected={a.industries} onToggle={(v) => toggle("industries", v, 5)} max={5} />
              <div>
                <div className="mb-2 text-sm font-medium">Company size</div>
                <div className="grid gap-2 sm:grid-cols-4">
                  {COMPANY_SIZES.map((c) => <Choice key={c.value} selected={a.companySize === c.value} onClick={() => set("companySize", c.value)}>{c.label}</Choice>)}
                </div>
              </div>
            </div>
          )}
          {step === 6 && (
            <div className="grid gap-4">
              <label className="block text-sm"><span className="font-medium">Years of experience</span>
                <input type="number" min={0} max={50} value={a.yearsExperience} onChange={(e) => set("yearsExperience", Number(e.target.value))}
                       className="mt-1 w-32 rounded-lg border border-neutral-300 px-3 py-2.5" />
              </label>
              <Text label="Your best result for a client (optional)" value={a.standoutResult} onChange={(v) => set("standoutResult", v)}
                    placeholder="Cut a broker's admin time by 12 hours a week" />
              <p className="text-xs text-neutral-500">Timezone detected: <strong>{a.timezone.replace(/_/g, " ")}</strong>. Used for your booking calendar.</p>
            </div>
          )}
        </div>

        {state.status === "error" && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{state.message}</p>}

        <div className="mt-8 flex items-center justify-between">
          <Button variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={step === 0}><ArrowLeft className="size-4" /> Back</Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={() => setStep((s) => s + 1)} disabled={!canContinue}>Continue <ArrowRight className="size-4" /></Button>
          ) : (
            <form action={action}>
              <input type="hidden" name="answers" value={JSON.stringify(a)} />
              <Button type="submit" disabled={!canContinue}><Sparkles className="size-4" /> Build my storefront</Button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

function Text({ label, value, onChange, placeholder, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <label className="block text-sm"><span className="font-medium">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} maxLength={200}
             className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2.5 focus:border-brand-600 focus:outline-none" />
    </label>
  );
}

function Money({ label, suffix, value, onChange }: { label: string; suffix: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm"><span className="font-medium">{label}</span>
      <span className="mt-1 flex items-center rounded-lg border border-neutral-300 px-3 focus-within:border-brand-600">
        <span className="text-neutral-500">$</span>
        <input type="number" min={0} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full px-1 py-2.5 focus:outline-none" />
        <span className="shrink-0 text-neutral-500">{suffix}</span>
      </span>
    </label>
  );
}

function Choice({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
            className={cn("flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm transition",
                          selected ? "border-brand-600 bg-brand-50 font-medium text-navy-900" : "border-neutral-200 hover:border-neutral-400")}>
      {children}{selected && <Check className="size-4 shrink-0 text-brand-700" aria-hidden />}
    </button>
  );
}

function Chips({ options, labels, selected, onToggle, max }: {
  options: readonly string[]; labels?: Record<string, string>; selected: string[]; onToggle: (v: string) => void; max: number;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = selected.includes(o);
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)} disabled={!on && selected.length >= max}
                  className={cn("rounded-full border px-3.5 py-1.5 text-sm transition disabled:opacity-40",
                                on ? "border-brand-600 bg-navy-900 text-white" : "border-neutral-300 bg-white hover:border-neutral-500")}>
            {labels?.[o] ?? o}
          </button>
        );
      })}
    </div>
  );
}
