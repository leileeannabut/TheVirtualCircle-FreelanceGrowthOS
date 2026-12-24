/**
 * Plan catalog mirrored from the `plans` table (supabase/migrations/0001_init.sql, 0008_free_plan.sql, 0009_workspace_tools.sql).
 * The DB is the source of truth for enforcement (triggers + RPCs); this copy powers
 * the pricing page, upgrade prompts and UI gating without a round trip.
 */
export type PlanTier = "free" | "starter" | "growth" | "agency";

export interface PlanEntitlements {
  tier: PlanTier;
  name: string;
  monthlyPriceCents: number;
  annualPriceCentsPerMonth: number; // 20% off, billed yearly
  emailsMonthly: number;
  activeCampaignsLimit: number | null; // null = unlimited
  activeContractsLimit: number | null;
  storefrontsLimit: number;
  customDomain: boolean;
  removePoweredBy: boolean;
  clientPortal: boolean;
  whiteLabelPortal: boolean;
  customSowTemplates: boolean;
  funnelsLimit: number | null; // published funnels; null = unlimited
  funnelAbTesting: boolean;
}

export const PLANS: Record<PlanTier, PlanEntitlements> = {
  free: {
    tier: "free", name: "Free",
    monthlyPriceCents: 0, annualPriceCentsPerMonth: 0,
    emailsMonthly: 0, activeCampaignsLimit: 0,
    activeContractsLimit: 1, storefrontsLimit: 1,
    customDomain: false, removePoweredBy: false, clientPortal: false,
    whiteLabelPortal: false, customSowTemplates: false,
    funnelsLimit: 0, funnelAbTesting: false,
  },
  starter: {
    tier: "starter", name: "Starter",
    monthlyPriceCents: 3900, annualPriceCentsPerMonth: 3100,
    emailsMonthly: 500, activeCampaignsLimit: 1,
    activeContractsLimit: 3, storefrontsLimit: 1,
    customDomain: false, removePoweredBy: false, clientPortal: false,
    whiteLabelPortal: false, customSowTemplates: false,
    funnelsLimit: 1, funnelAbTesting: false,
  },
  growth: {
    tier: "growth", name: "Growth",
    monthlyPriceCents: 7900, annualPriceCentsPerMonth: 6300,
    emailsMonthly: 2500, activeCampaignsLimit: null,
    activeContractsLimit: null, storefrontsLimit: 1,
    customDomain: true, removePoweredBy: true, clientPortal: true,
    whiteLabelPortal: false, customSowTemplates: false,
    funnelsLimit: 5, funnelAbTesting: true,
  },
  agency: {
    tier: "agency", name: "Agency",
    monthlyPriceCents: 14900, annualPriceCentsPerMonth: 11900,
    emailsMonthly: 10000, activeCampaignsLimit: null,
    activeContractsLimit: null, storefrontsLimit: 5,
    customDomain: true, removePoweredBy: true, clientPortal: true,
    whiteLabelPortal: true, customSowTemplates: true,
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
  "1 active contract with e-\u2060sign",
  "On our domain, with our badge",
] as const;

/** Has a running Stripe subscription. A Free workspace is "active" too, so the status alone does not say. */
export function hasPaidPlan(tier: PlanTier, status: string) {
  return tier !== "free" && ["active", "trialing", "past_due"].includes(status);
}

export function nextTier(tier: PlanTier): PlanTier | null {
  return tier === "free" ? "starter" : tier === "starter" ? "growth" : tier === "growth" ? "agency" : null;
}
