import type { Metadata } from "next";
import {
  ArrowRight, Check, FileSignature, LayoutPanelTop, Mail, Store, Users, Workflow,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { appUrl } from "@/lib/hosts";
import { PLANS, TOPUP_PACK, type PlanTier } from "@/lib/plans";
import { formatMoney, formatNumber, cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "The Virtual Circle · The growth engine for virtual assistants",
  description:
    "A white-label storefront, lead engine, AI outreach, funnels, e-contracts and a client portal. Everything a virtual assistant needs to find and keep clients.",
};

const FEATURES = [
  { icon: Store, title: "White-label storefront", body: "Your own page with packages, tools and a booking calendar. Your brand, never another VA beside you." },
  { icon: Users, title: "Lead engine", body: "Verified decision-maker contacts matched to your ideal client, released weekly so your pipeline stays steady." },
  { icon: Mail, title: "AI outreach", body: "Personalised email sequences written from your profile, sent from your own mailbox." },
  { icon: Workflow, title: "Funnels", body: "Lead-magnet and application funnels with qualification routing and A/B testing built in." },
  { icon: FileSignature, title: "Contracts and e-\u2060sign", body: "Send a statement of work, collect a legally binding signature and take the deposit in one flow." },
  { icon: LayoutPanelTop, title: "Client portal", body: "Hours, deliverables, invoices and shared links in one place your clients can log in to." },
] as const;

const TIERS: PlanTier[] = ["starter", "growth", "agency"];

function highlights(t: PlanTier) {
  const p = PLANS[t];
  return [
    `${formatNumber(p.leadCreditsMonthly)} lead credits a month`,
    `${formatNumber(p.emailsMonthly)} outreach emails a month`,
    p.activeCampaignsLimit ? `${p.activeCampaignsLimit} active campaign` : "Unlimited campaigns",
    p.activeContractsLimit ? `${p.activeContractsLimit} active contracts with e-\u2060sign` : "Unlimited contracts with e-\u2060sign",
    p.storefrontsLimit > 1 ? `${p.storefrontsLimit} storefronts` : p.customDomain ? "Custom domain, no platform badge" : "Storefront on our domain",
    p.connectFeeBps ? `${(p.connectFeeBps / 100).toFixed(1)}% payment fee` : "0% platform payment fee",
  ];
}

export default function HomePage() {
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
              Answer seven questions and get a branded storefront, three priced packages and your first outreach sequence. Then let the lead engine fill your calendar.
            </p>
            <div className="mt-10 flex flex-wrap justify-center gap-3">
              <a href={signup} className="inline-flex h-12 items-center gap-2 rounded-full bg-brand-500 px-6 font-semibold text-navy-900 hover:bg-brand-300">
                Build my storefront <ArrowRight className="size-4" aria-hidden />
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
                <p className="mt-2 text-lg font-medium text-neutral-700">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="pricing" className="bg-neutral-50 py-20" aria-labelledby="pricing-title">
          <div className="px-6 lg:px-12 2xl:px-20">
            <h2 id="pricing-title" className="text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">Simple pricing</h2>
            <p className="mt-4 text-lg font-medium text-neutral-700 sm:text-xl">Save 20% with annual billing. Need more leads? Add {formatNumber(TOPUP_PACK.credits)} credits for {formatMoney(TOPUP_PACK.priceCents)} any time.</p>
            <div className="mt-10 grid gap-5 lg:grid-cols-3">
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
                    <p className="mt-1 text-base font-medium text-neutral-700">or {formatMoney(p.annualPriceCentsPerMonth)}/month billed yearly</p>
                    <ul className="mt-5 flex-1 space-y-3 text-lg font-medium">
                      {highlights(t).map((f) => (
                        <li key={f} className="flex gap-2"><Check className="mt-1 size-5 shrink-0 text-brand-700" aria-hidden />{f}</li>
                      ))}
                    </ul>
                    <a href={`${signup}?plan=${t}`}
                       className={cn("mt-6 inline-flex h-12 items-center justify-center rounded-full text-base font-semibold",
                                     popular ? "bg-navy-900 text-white hover:bg-navy-800" : "border border-neutral-300 hover:bg-neutral-50")}>
                      Start with {p.name}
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
        <nav aria-label="Our network" className="flex w-full flex-wrap gap-x-5 gap-y-2">
          <span>Our network:</span>
          <a href="https://lattivo.thevirtualcircle.workers.dev/" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-neutral-900">Lattivo (business systems for small companies)</a>
          <a href="https://thevirtualcircle.pages.dev/" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-neutral-900">The Virtual Circle (VA community)</a>
          <a href="https://thevirtualcirclelms.thevirtualcircle.workers.dev/" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-neutral-900">VA Bootcamp (training)</a>
          <a href="https://bridge-desk.thevirtualcircle.workers.dev/" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-neutral-900">BridgeDesk (remote jobs and hiring)</a>
        </nav>
      </footer>
    </div>
  );
}
