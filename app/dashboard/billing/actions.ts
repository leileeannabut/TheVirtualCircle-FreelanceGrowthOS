"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/dashboard";
import { appUrl } from "@/lib/hosts";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { hasPaidPlan, PAID_TIERS } from "@/lib/plans";
import { stripe } from "@/lib/stripe/server";

const checkoutInput = z.object({
  tier: z.enum(PAID_TIERS),
  interval: z.enum(["month", "year"]),
});

/** Subscribe. Existing subscribers are sent to the portal to switch plans (Stripe pro-rates there). */
export async function startCheckout(formData: FormData) {
  const { tier, interval } = checkoutInput.parse({ tier: formData.get("tier"), interval: formData.get("interval") });
  const { supabase, workspace, user, role } = await requireWorkspace();
  if (role !== "owner" && role !== "admin") redirect("/dashboard/billing?error=forbidden");

  const { data: ws } = await supabase.from("workspaces")
    .select("id, stripe_customer_id, subscription_status, plan_tier").eq("id", workspace.id).single();
  if (!ws) redirect("/dashboard/billing?error=workspace");
  if (ws.stripe_customer_id && hasPaidPlan(ws.plan_tier, ws.subscription_status)) return openPortalFor(ws.stripe_customer_id);

  // stripe_prices is service-role only (it's catalog config, not tenant data).
  const admin = createSupabaseAdminClient();
  const { data: price } = await admin.from("stripe_prices").select("stripe_price_id")
    .eq("product_kind", "subscription").eq("tier", tier).eq("interval", interval).eq("active", true).maybeSingle();
  if (!price) redirect("/dashboard/billing?error=price");

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: price.stripe_price_id, quantity: 1 }],
    ...(ws.stripe_customer_id ? { customer: ws.stripe_customer_id } : { customer_email: user.email }),
    client_reference_id: ws.id,
    subscription_data: { metadata: { workspace_id: ws.id, tier } },
    metadata: { kind: "subscription", workspace_id: ws.id },
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    success_url: appUrl("/dashboard/billing?checkout=success"),
    cancel_url: appUrl(`/dashboard/billing?checkout=canceled&interval=${interval}`),
  });
  redirect(session.url!);
}

export async function openBillingPortal() {
  const { supabase, workspace, role } = await requireWorkspace();
  if (role !== "owner" && role !== "admin") redirect("/dashboard/billing?error=forbidden");
  const { data: ws } = await supabase.from("workspaces").select("stripe_customer_id").eq("id", workspace.id).single();
  if (!ws?.stripe_customer_id) redirect("/dashboard/billing");
  return openPortalFor(ws.stripe_customer_id);
}

async function openPortalFor(customer: string): Promise<never> {
  const session = await stripe.billingPortal.sessions.create({
    customer,
    return_url: appUrl("/dashboard/billing"),
    ...(process.env.STRIPE_PORTAL_CONFIGURATION ? { configuration: process.env.STRIPE_PORTAL_CONFIGURATION } : {}),
  });
  redirect(session.url);
}
