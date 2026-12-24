"use server";

import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/dashboard";
import { appUrl } from "@/lib/hosts";
import { hasPaidPlan, TOPUP_PACK } from "@/lib/plans";
import { stripe } from "@/lib/stripe/server";

/** One-click top-up: 250 non-expiring lead credits for $19 via Stripe Checkout. */
export async function buyCreditTopUp() {
  const { supabase, workspace, user } = await requireWorkspace();

  // RLS-scoped read: only succeeds if the caller is a member of this workspace.
  const { data: ws } = await supabase.from("workspaces").select("id, stripe_customer_id, plan_tier, subscription_status").eq("id", workspace.id).single();
  if (!ws) throw new Error("Workspace not found");
  if (!hasPaidPlan(ws.plan_tier, ws.subscription_status)) redirect("/dashboard/billing"); // credits need a paid plan

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price: process.env.STRIPE_PRICE_TOPUP_250!, quantity: 1 }],
    ...(ws.stripe_customer_id ? { customer: ws.stripe_customer_id } : { customer_email: user.email }),
    client_reference_id: ws.id,
    metadata: { kind: "credit_topup", workspace_id: ws.id, credits: String(TOPUP_PACK.credits) },
    payment_intent_data: { metadata: { kind: "credit_topup", workspace_id: ws.id } },
    success_url: appUrl("/dashboard?topup=success"),
    cancel_url: appUrl("/dashboard?topup=canceled"),
  });

  redirect(session.url!);
}
