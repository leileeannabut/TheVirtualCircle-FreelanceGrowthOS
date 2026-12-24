import "server-only";
import { domainsReady, gmailReady } from "@/lib/features";
import { FREE_HIGHLIGHTS, PLANS, type PlanTier } from "@/lib/plans";
import { formatNumber } from "@/lib/utils";

/** What each plan includes, for the pricing cards. What still needs an outside account says so (lib/features.ts). */
export function planFeatures(t: PlanTier): readonly string[] {
  if (t === "free") return FREE_HIGHLIGHTS;
  const p = PLANS[t], soon = (ready: boolean) => (ready ? "" : " (coming soon)");
  return [
    "Leads: add, import and follow up",
    `Up to ${formatNumber(p.emailsMonthly)} outreach emails a month from your Gmail${soon(gmailReady())}`,
    p.activeCampaignsLimit ? `${p.activeCampaignsLimit} active campaign` : "Unlimited campaigns",
    p.activeContractsLimit ? `${p.activeContractsLimit} active contracts with e-\u2060sign` : "Unlimited contracts with e-\u2060sign",
    "Clients, hours and invoices, with no payment fee",
    p.funnelsLimit ? `${p.funnelsLimit} published funnel${p.funnelsLimit > 1 ? "s" : ""}${p.funnelAbTesting ? " with A/B testing" : ""}` : "Unlimited funnels with A/B testing",
    ...(p.clientPortal ? [p.whiteLabelPortal ? "Client portal without our name" : "Client portal"] : []),
    ...(p.storefrontsLimit > 1 ? [`${p.storefrontsLimit} storefronts`] : []),
    ...(p.customSowTemplates ? ["Your own contract templates"] : []),
    p.customDomain ? `Your own web address${soon(domainsReady())}` : "Storefront on our domain, with our badge",
    ...(p.removePoweredBy ? ["No badge on your storefront"] : []),
  ];
}
