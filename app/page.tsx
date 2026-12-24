import type { Metadata } from "next";
import { connection } from "next/server";
import {
  ArrowRight, Check, FileSignature, LayoutPanelTop, Mail, Store, Users, Workflow,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { appUrl } from "@/lib/hosts";
import { gmailReady } from "@/lib/features";
import { planFeatures } from "@/lib/plan-copy";
import { PAID_TIERS, PLANS, type PlanTier } from "@/lib/plans";
import { formatMoney, cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "The Virtual Circle · The growth engine for virtual assistants",
  description:
    "A storefront, leads, email outreach, funnels, e-contracts, invoices and a client portal. Everything a virtual assistant needs to find and keep clients.",
};

const FEATURES = [
  { icon: Store, title: "White-label storefront", body: "Your own page with packages, tools and a booking calendar. Your brand, never another VA beside you." },
  { icon: Users, title: "Leads", body: "Everyone who books a call or fills in a funnel lands in one list. Import your own contacts and move each person from first hello to signed." },
  { icon: Mail, title: "Outreach", body: "Email sequences with follow-ups, sent from your own Gmail, so every reply lands in your inbox." },
  { icon: Workflow, title: "Funnels", body: "Lead-magnet and application funnels with qualification routing and A/B testing built in." },
  { icon: FileSignature, title: "Contracts and e-\u2060sign", body: "Send a statement of work by private link and collect a signature with a full record. Your payment details appear right after signing." },
  { icon: LayoutPanelTop, title: "Client portal", body: "Hours, tasks, invoices and shared links on one private page for each client." },
] as const;

const TIERS: PlanTier[] = ["free", ...PAID_TIERS];

export default async function HomePage() {
  await connection(); // what is ready depends on the keys set on the server, not on the build
  const gmail = gmailReady();
  const signup = appUrl("/signup");
  return (
    <div className="tvc bg-white text-neutral-900">
      <header className="flex h-16 items-center justify-between px-4 max-[359px]:px-2 sm:px-6 lg:px-12 2xl:px-20">
        <Logo className="h-6 sm:h-8" />
        <nav className="flex items-center gap-1 text-sm max-[359px]:text-xs sm:gap-2">
          <a href="#pricing" className="hidden rounded-full px-4 py-2 text-neutral-600 hover:bg-neutral-100 sm:block">Pricing</a>
          <a href={appUrl("/login")} className="rounded-full px-2 py-2 whitespace-nowrap text-neutral-600 hover:bg-neutral-100 sm:px-4">Log in</a>
          <a href={signup} className="rounded-full bg-navy-900 px-3 py-2 font-medium whitespace-nowrap sm:px-4 text-white hover:bg-navy-800">Get started</a>
        </nav>
      </header>

      <main>
        <section>
          <div className="relative overflow-hidden bg-[#0D1B2A] px-6 py-20 text-center sm:px-12 sm:py-28 lg:py-36">
            <LogoMark tone="color" decorative className="pointer-events-none absolute -top-24 -right-24 size-96 opacity-20" />
            <p className="text-sm font-semibold tracking-widest text-[#E0A96D] uppercase">For virtual assistants</p>
            <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-balance text-white sm:text-6xl">
              Find clients, sign them and get paid. All in one circle.
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-[#E5E7EB]">
              Answer seven questions and get a branded storefront, three priced packages and a draft of your first outreach emails. Then share your page and let clients book you.
            </p>
            <div className="mt-10 flex flex-wrap justify-center gap-3">
              <a href={signup} className="inline-flex h-12 items-center gap-2 rounded-full bg-brand-500 px-6 font-semibold text-navy-900 hover:bg-brand-300">
                Start free <ArrowRight className="size-4" aria-hidden />
              </a>
              <a href="#pricing" className="inline-flex h-12 items-center rounded-full border border-white/40 px-6 font-medium text-white hover:bg-white/10">
                See pricing
              </a>
            </div>
          </div>
        </section>

        <section className="px-6 lg:px-12 2xl:px-20 py-20" aria-labelledby="features">
          <h2 id="features" className="max-w-4xl text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl">Six tools you would otherwise stitch together yourself</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-2xl border border-neutral-200 p-6 lg:p-8">
                <div className="grid size-14 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon className="size-7" aria-hidden /></div>
                <h3 className="mt-5 text-2xl font-bold lg:text-3xl">{title}</h3>
                {title === "Outreach" && !gmail && <p className="mt-1 text-base font-semibold text-brand-700">Coming soon</p>}
                <p className="mt-2 text-lg font-medium text-neutral-700">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="bg-neutral-50 py-20" aria-labelledby="pricing-title">
          <div className="px-6 lg:px-12 2xl:px-20">
            <h2 id="pricing-title" className="text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">Simple pricing</h2>
            <p className="mt-4 text-lg font-medium text-neutral-700 sm:text-xl">Start free and upgrade when you need more. Save 20% with annual billing.</p>
            <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
              {TIERS.map((t) => {
                const p = PLANS[t];
                const popular = t === "growth";
                return (
                  <article key={t} className={cn("flex flex-col rounded-2xl border bg-white p-6", popular ? "border-brand-600 ring-1 ring-brand-600" : "border-neutral-200")}>
                    <div className="flex items-center justify-between">
                      <h3 className="text-2xl font-bold lg:text-3xl">{p.name}</h3>
                      {popular && <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-brand-700">Most popular</span>}
                    </div>
                    <p className="mt-4"><span className="text-5xl font-bold tracking-tight lg:text-6xl">{formatMoney(p.monthlyPriceCents)}</span>
                      <span className="text-lg font-medium text-neutral-700"> /month</span></p>
                    <p className="mt-1 text-base font-medium text-neutral-700">{t === "free" ? "No card needed" : `or ${formatMoney(p.annualPriceCentsPerMonth)}/month billed yearly`}</p>
                    <ul className="mt-5 flex-1 space-y-3 text-lg font-medium">
                      {planFeatures(t).map((f) => (
                        <li key={f} className="flex gap-2"><Check className="mt-1 size-5 shrink-0 text-brand-700" aria-hidden />{f}</li>
                      ))}
                    </ul>
                    <a href={t === "free" ? signup : `${signup}?plan=${t}`}
                       className={cn("mt-6 inline-flex h-12 items-center justify-center rounded-full text-base font-semibold",
                                     popular ? "bg-navy-900 text-white hover:bg-navy-800" : "border border-neutral-300 hover:bg-neutral-50")}>
                      {t === "free" ? "Start free" : `Start with ${p.name}`}
                    </a>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-4 px-6 lg:px-12 2xl:px-20 py-10 text-sm text-neutral-600">
        <Logo className="h-6" />
        <p>© {new Date().getFullYear()} The Virtual Circle</p>
      </footer>
    </div>
  );
}
