/**
 * Stripe webhook for the PLATFORM account (VA subscriptions + credit top-ups).
 * Connected-account events (client invoices/deposits) go to /api/webhooks/stripe-connect
 * with their own signing secret.
 *
 * Guarantees:
 *   - Signature verified against the raw body.
 *   - Idempotent: every event id is recorded in `stripe_events`; replays are no-ops, and
 *     the credit RPCs carry their own idempotency keys as a second line of defence.
 *   - Entitlements are derived from `workspaces.plan_tier` + `subscription_status`, which only
 *     this handler writes (column grants block clients from touching them).
 */
import type Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { stripe } from "@/lib/stripe/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { PlanTier } from "@/lib/plans";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export async function POST(req: NextRequest) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await req.text(), signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();

  // Claim the event. On a replay of an already-processed event, acknowledge and stop.
  const { data: existing } = await admin.from("stripe_events").select("processed_at").eq("id", event.id).maybeSingle();
  if (existing?.processed_at) return NextResponse.json({ received: true, duplicate: true });
  if (!existing) {
    await admin.from("stripe_events").insert({ id: event.id, type: event.type, payload: event as unknown as object });
  }

  try {
    await handleEvent(admin, event);
    await admin.from("stripe_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", event.id);
    return NextResponse.json({ received: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await admin.from("stripe_events").update({ error: message }).eq("id", event.id);
    console.error(`[stripe] ${event.type} ${event.id} failed:`, message);
    return NextResponse.json({ error: "handler failed" }, { status: 500 }); // Stripe retries with backoff
  }
}

async function handleEvent(admin: Admin, event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": // delayed methods (bank debits) are paid only now
      return onCheckoutCompleted(admin, event.data.object);

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return syncSubscription(admin, event.data.object.id);

    case "invoice.paid":
      return onInvoicePaid(admin, event.data.object);

    default:
      return; // acknowledged, intentionally ignored
  }
}

// ── checkout.session.completed ───────────────────────────────────────────────
async function onCheckoutCompleted(admin: Admin, session: Stripe.Checkout.Session) {
  const workspaceId = session.client_reference_id ?? session.metadata?.workspace_id;
  if (!workspaceId) throw new Error(`checkout ${session.id} has no workspace reference`);
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;

  if (customerId) {
    const { error } = await admin.from("workspaces").update({ stripe_customer_id: customerId }).eq("id", workspaceId).is("stripe_customer_id", null);
    if (error) throw new Error(`save customer: ${error.message}`);
  }

  if (session.mode === "payment" && session.metadata?.kind === "credit_topup") {
    if (session.payment_status !== "paid") return; // async methods → handled on checkout.session.async_payment_succeeded
    const credits = Number(session.metadata.credits);
    if (!Number.isInteger(credits) || credits <= 0) throw new Error("invalid credits metadata");
    const { error } = await admin.rpc("grant_topup_credits", {
      p_workspace: workspaceId,
      p_checkout_session: session.id,
      p_credits: credits,
      p_amount_cents: session.amount_total ?? 0,
    });
    if (error) throw new Error(`grant_topup_credits: ${error.message}`);
  }
  // mode === "subscription": the subscription itself is synced by customer.subscription.* events.
}

// ── customer.subscription.* ──────────────────────────────────────────────────
// Stripe does not promise the order of events, so the event only says WHICH subscription changed: its state is read from Stripe.
async function syncSubscription(admin: Admin, subscriptionId: string): Promise<Stripe.Subscription> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const workspaceId = await workspaceForCustomer(admin, customerId, sub.metadata?.workspace_id);

  const item = sub.items.data[0];
  if (!item) throw new Error(`subscription ${sub.id} has no items`);
  const { tier, interval } = await resolvePrice(admin, item.price.id);

  // Since API version 2025-03-31 ("basil"), billing periods live on subscription items.
  const periodStart = new Date(item.current_period_start * 1000).toISOString();
  const periodEnd = new Date(item.current_period_end * 1000).toISOString();

  const { data: previous } = await admin.from("subscriptions").select("tier").eq("id", sub.id).maybeSingle();

  const { error } = await admin.from("subscriptions").upsert({
    id: sub.id,
    workspace_id: workspaceId,
    stripe_price_id: item.price.id,
    tier,
    interval,
    status: sub.status,
    current_period_start: periodStart,
    current_period_end: periodEnd,
    cancel_at_period_end: sub.cancel_at_period_end,
    trial_end: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`upsert subscription: ${error.message}`);

  // Denormalised entitlement cache. Everything gated (badge, custom domain, storefront visibility,
  // campaign/contract limits, Connect fee) reads these two columns.
  // A subscription that ended (or never started) must not switch off a workspace that has another one running.
  if (!isRunning(sub.status)) {
    const { data: others, error: othersErr } = await admin.from("subscriptions").select("id, status").eq("workspace_id", workspaceId).neq("id", sub.id);
    if (othersErr) throw new Error(`read subscriptions: ${othersErr.message}`);
    if ((others ?? []).some((o) => isRunning(o.status as string))) return sub;
  }
  // With no subscription running, the workspace is on Free: its storefront stays online (0008_free_plan.sql switches off the rest).
  const plan = isRunning(sub.status) ? { plan_tier: tier, subscription_status: sub.status } : { plan_tier: "free", subscription_status: "active" };
  const { error: wsErr } = await admin.from("workspaces").update(plan).eq("id", workspaceId);
  if (wsErr) throw new Error(`update workspace: ${wsErr.message}`); // Stripe tries again

  // Mid-cycle UPGRADE: grant the pro-rated quota difference immediately instead of waiting for the
  // next period. Downgrades take effect when the next period opens.
  if (previous && previous.tier !== tier && isUpgrade(previous.tier as PlanTier, tier)) {
    const { error: upErr } = await admin.rpc("grant_upgrade_delta", {
      p_workspace: workspaceId, p_from_tier: previous.tier, p_to_tier: tier, p_reference: sub.id,
    });
    if (upErr) throw new Error(`grant_upgrade_delta: ${upErr.message}`);
  }
  return sub;
}

// ── invoice.paid → open a new monthly usage window + schedule weekly credit drips ──
async function onInvoicePaid(admin: Admin, invoice: Stripe.Invoice) {
  const subRef = invoice.parent?.subscription_details?.subscription;
  if (!subRef) return; // one-off invoice
  // Only cycle starts open a period; proration invoices (subscription_update) do not.
  if (invoice.billing_reason !== "subscription_create" && invoice.billing_reason !== "subscription_cycle") return;

  const subscription = await syncSubscription(admin, typeof subRef === "string" ? subRef : subRef.id); // ensure tier/status are current before granting credits

  const item = subscription.items.data[0]!;
  const { tier, interval } = await resolvePrice(admin, item.price.id);
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const workspaceId = await workspaceForCustomer(admin, customerId, subscription.metadata?.workspace_id);

  const start = new Date(item.current_period_start * 1000);
  // Annual plans: quotas still reset monthly. Open month 1 here; pg_cron's
  // roll_annual_usage_periods() opens months 2–12.
  const end = interval === "year" ? addMonthsClamped(start, 1) : new Date(item.current_period_end * 1000);

  const { error } = await admin.rpc("open_usage_period", {
    p_workspace: workspaceId, p_tier: tier, p_start: start.toISOString(), p_end: end.toISOString(),
  });
  if (error) throw new Error(`open_usage_period: ${error.message}`);
}

// ── helpers ──────────────────────────────────────────────────────────────────
async function workspaceForCustomer(admin: Admin, customerId: string, metadataWorkspaceId?: string) {
  const { data } = await admin.from("workspaces").select("id").eq("stripe_customer_id", customerId).maybeSingle();
  if (data) return data.id as string;
  if (metadataWorkspaceId) {
    const { error } = await admin.from("workspaces").update({ stripe_customer_id: customerId }).eq("id", metadataWorkspaceId);
    if (error) throw new Error(`save customer: ${error.message}`);
    return metadataWorkspaceId;
  }
  throw new Error(`no workspace for customer ${customerId}`);
}

async function resolvePrice(admin: Admin, priceId: string): Promise<{ tier: PlanTier; interval: "month" | "year" }> {
  const { data, error } = await admin.from("stripe_prices").select("tier, interval")
    .eq("stripe_price_id", priceId).eq("product_kind", "subscription").maybeSingle();
  if (error || !data?.tier || !data.interval) throw new Error(`unknown subscription price ${priceId}`);
  return { tier: data.tier as PlanTier, interval: data.interval as "month" | "year" };
}

const isRunning = (status: string) => status === "active" || status === "trialing" || status === "past_due";

const TIER_RANK: Record<PlanTier, number> = { free: 0, starter: 1, growth: 2, agency: 3 };
function isUpgrade(from: PlanTier, to: PlanTier) {
  return TIER_RANK[to] > TIER_RANK[from];
}

function addMonthsClamped(d: Date, months: number) {
  const r = new Date(d);
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, lastDay));
  return r;
}
