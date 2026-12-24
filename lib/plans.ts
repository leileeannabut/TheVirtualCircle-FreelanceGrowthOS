/**
 * Plan catalog mirrored from the `plans` table (supabase/migrations/0001_init.sql, 0008_free_plan.sql).
 * The DB is the source of truth for enforcement (triggers + RPCs); this copy powers
 * the pricing page, upgrade prompts and UI gating without a round trip.
 */
export type PlanTier = "free" | "starter" | "growth" | "agency";

export interface PlanEntitlements {
  tier: PlanTier;
  name: string;
  monthlyPriceCents: number;
  annualPriceCentsPerMonth: number; // 20% off, billed yearly
  leadCreditsMonthly: number;
  leadChannels: ReadonlyArray<"email" | "linkedin" | "phone" | "hiring_signals">;
  emailsMonthly: number;
  activeCampaignsLimit: number | null; // null = unlimited
  aiGenerationsMonthly: number | null; // null = unlimited (fair-use cap applies)
  activeContractsLimit: number | null;
  storefrontsLimit: number;
  customDomain: boolean;
  removePoweredBy: boolean;
  clientPortal: boolean;
  whiteLabelPortal: boolean;
  customSowTemplates: boolean;
  connectFeeBps: number; // platform application fee on Stripe Connect invoices
  funnelsLimit: number | null; // published funnels; null = unlimited
  funnelAbTesting: boolean;
}

export const PLANS: Record<PlanTier, PlanEntitlements> = {
  free: {
    tier: "free", name: "Free",
    monthlyPriceCents: 0, annualPriceCentsPerMonth: 0,
    leadCreditsMonthly: 0, leadChannels: [],
    emailsMonthly: 0, activeCampaignsLimit: 0,
    aiGenerationsMonthly: 0, activeContractsLimit: 1, storefrontsLimit: 1,
    customDomain: false, removePoweredBy: false, clientPortal: false,
    whiteLabelPortal: false, customSowTemplates: false, connectFeeBps: 150,
    funnelsLimit: 0, funnelAbTesting: false,
  },
  starter: {
    tier: "starter", name: "Starter",
    monthlyPriceCents: 3900, annualPriceCentsPerMonth: 3100,
    leadCreditsMonthly: 150, leadChannels: ["email"],
    emailsMonthly: 500, activeCampaignsLimit: 1,
    aiGenerationsMonthly: 50, activeContractsLimit: 3, storefrontsLimit: 1,
    customDomain: false, removePoweredBy: false, clientPortal: false,
    whiteLabelPortal: false, customSowTemplates: false, connectFeeBps: 150,
    funnelsLimit: 1, funnelAbTesting: false,
  },
  growth: {
    tier: "growth", name: "Growth",
    monthlyPriceCents: 7900, annualPriceCentsPerMonth: 6300,
    leadCreditsMonthly: 600, leadChannels: ["email", "linkedin"],
    emailsMonthly: 2500, activeCampaignsLimit: null,
    aiGenerationsMonthly: null, activeContractsLimit: null, storefrontsLimit: 1,
    customDomain: true, removePoweredBy: true, clientPortal: true,
    whiteLabelPortal: false, customSowTemplates: false, connectFeeBps: 50,
    funnelsLimit: 5, funnelAbTesting: true,
  },
  agency: {
    tier: "agency", name: "Agency",
    monthlyPriceCents: 14900, annualPriceCentsPerMonth: 11900,
    leadCreditsMonthly: 2000, leadChannels: ["email", "linkedin", "phone", "hiring_signals"],
    emailsMonthly: 10000, activeCampaignsLimit: null,
    aiGenerationsMonthly: null, activeContractsLimit: null, storefrontsLimit: 5,
    customDomain: true, removePoweredBy: true, clientPortal: true,
    whiteLabelPortal: true, customSowTemplates: true, connectFeeBps: 0,
    funnelsLimit: null, funnelAbTesting: true,
  },
};

/** The plans sold through Stripe. Free has no Stripe price. */
export const PAID_TIERS = ["starter", "growth", "agency"] as const satisfies readonly PlanTier[];

/** What Free includes, for the pricing cards. List only what works today. */
export const FREE_HIGHLIGHTS = [
  "Your own storefront page",
  "Service packages with your prices",
  "Booking calendar for discovery calls",
  "On our domain, with our badge",
] as const;

/** Has a running Stripe subscription. A Free workspace is "active" too, so the status alone does not say. */
export function hasPaidPlan(tier: PlanTier, status: string) {
  return tier !== "free" && ["active", "trialing", "past_due"].includes(status);
}

/** "Unlimited" AI is fair-use: past this many generations/month we throttle to 1/min. */
export const AI_FAIR_USE_SOFT_CAP = 1500;

export const TOPUP_PACK = { credits: 250, priceCents: 1900 } as const;

export function applicationFeeCents(amountCents: number, tier: PlanTier) {
  return Math.round((amountCents * PLANS[tier].connectFeeBps) / 10_000);
}

export function nextTier(tier: PlanTier): PlanTier | null {
  return tier === "free" ? "starter" : tier === "starter" ? "growth" : tier === "growth" ? "agency" : null;
}
