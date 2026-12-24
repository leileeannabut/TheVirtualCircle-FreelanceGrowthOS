#!/usr/bin/env node
/**
 * Creates (or reconciles) The Virtual Circle's Stripe catalog and mirrors it into `stripe_prices`.
 * Safe to run repeatedly: products are found by metadata, prices by lookup_key.
 *
 *   npm run stripe:setup              # uses .env.local
 *   npm run stripe:setup -- --dry-run # show what would change
 *
 * Prices come from the `plans` table (the source of truth), so change a price there
 * (in a migration) and re-run: a new Stripe price is created, the lookup key moves to it,
 * and the old price is marked inactive. Existing subscribers stay on their old price
 * until you migrate them.
 */
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const DRY = process.argv.includes("--dry-run");
const TOPUP = { credits: 250, amountCents: 1900 }; // keep in sync with TOPUP_PACK in lib/plans.ts

for (const k of ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (!process.env[k]) {
    console.error(`Missing ${k}. Run with: node --env-file=.env.local scripts/setup-stripe.mjs`);
    process.exit(1);
  }
}
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const mode = process.env.STRIPE_SECRET_KEY.startsWith("sk_live") ? "LIVE" : "test";
const log = (...a) => console.log(DRY ? "[dry-run]" : "", ...a);

async function ensureProduct(key, name, description) {
  const res = await stripe.products.search({ query: `metadata['tvc_key']:'${key}'` });
  const found = res.data[0];
  if (found) {
    if (found.name !== name || !found.active) {
      log(`update product ${key}`);
      if (!DRY) return stripe.products.update(found.id, { name, description, active: true });
    }
    return found;
  }
  log(`create product ${key}`);
  if (DRY) return { id: `prod_DRY_${key}` };
  return stripe.products.create({ name, description, metadata: { tvc_key: key } });
}

/** Active price for lookupKey with this amount/interval; creates it (moving the key) when it differs. */
async function ensurePrice(product, lookupKey, amount, recurring) {
  const { data } = await stripe.prices.list({ lookup_keys: [lookupKey] });
  const cur = data[0];
  const same = cur && cur.active && cur.unit_amount === amount && cur.currency === "usd"
    && (recurring ? cur.recurring?.interval === recurring.interval : !cur.recurring);
  if (same) return { price: cur, replaced: null };
  log(`${cur ? "replace" : "create"} price ${lookupKey} -> $${(amount / 100).toFixed(2)}${recurring ? `/${recurring.interval}` : ""}`);
  if (DRY) return { price: { id: `price_DRY_${lookupKey}` }, replaced: cur?.id ?? null };
  const price = await stripe.prices.create({
    product: product.id, currency: "usd", unit_amount: amount, lookup_key: lookupKey, transfer_lookup_key: true,
    ...(recurring ? { recurring } : {}), metadata: { tvc_key: lookupKey },
  });
  if (cur) await stripe.prices.update(cur.id, { active: false });
  return { price, replaced: cur?.id ?? null };
}

async function main() {
  console.log(`Stripe ${mode} mode${DRY ? " (dry run)" : ""}`);
  const { data: plans, error } = await db.from("plans")
    .select("tier, name, monthly_price_cents, annual_price_cents_per_month").gt("monthly_price_cents", 0).order("monthly_price_cents"); // Free is not sold
  if (error || !plans?.length) throw new Error(`Couldn't read plans table: ${error?.message ?? "empty"}`);

  const rows = [];
  const superseded = [];
  const portalProducts = [];

  for (const p of plans) {
    const product = await ensureProduct(`plan_${p.tier}`, `The Virtual Circle ${p.name}`, `${p.name} plan`);
    const priceIds = [];
    for (const [interval, amount] of [["month", p.monthly_price_cents], ["year", p.annual_price_cents_per_month * 12]]) {
      const { price, replaced } = await ensurePrice(product, `tvc_${p.tier}_${interval}`, amount, { interval });
      rows.push({ stripe_price_id: price.id, tier: p.tier, interval, product_kind: "subscription", credits: null, active: true });
      if (replaced) superseded.push(replaced);
      priceIds.push(price.id);
    }
    portalProducts.push({ product: product.id, prices: priceIds });
  }

  const topProduct = await ensureProduct("credit_topup", `${TOPUP.credits} lead credits`, "Rollover lead credits that never expire");
  const top = await ensurePrice(topProduct, `tvc_topup_${TOPUP.credits}`, TOPUP.amountCents, null);
  rows.push({ stripe_price_id: top.price.id, tier: null, interval: null, product_kind: "credit_topup", credits: TOPUP.credits, active: true });
  if (top.replaced) superseded.push(top.replaced);

  // Customer portal: card updates, invoices, cancel at period end, and plan switches between our prices.
  const configs = await stripe.billingPortal.configurations.list({ limit: 100 });
  const existing = configs.data.find((c) => c.metadata?.tvc_key === "default" && c.active);
  const portal = {
    business_profile: { headline: "Manage your The Virtual Circle subscription" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true, mode: "at_period_end",
        cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "unused", "switched_service", "other"] },
      },
      subscription_update: {
        enabled: true, default_allowed_updates: ["price"], proration_behavior: "create_prorations", products: portalProducts,
      },
    },
    metadata: { tvc_key: "default" },
  };
  let portalId = existing?.id ?? "bpc_DRY";
  if (!DRY) {
    if (existing) await stripe.billingPortal.configurations.update(existing.id, portal);
    else portalId = (await stripe.billingPortal.configurations.create(portal)).id;
  }
  log(`${existing ? "update" : "create"} portal configuration ${portalId}`);

  if (!DRY) {
    const { error: upErr } = await db.from("stripe_prices").upsert(rows, { onConflict: "stripe_price_id" });
    if (upErr) throw new Error(`stripe_prices upsert failed: ${upErr.message}`);
    if (superseded.length) {
      const { error: oldErr } = await db.from("stripe_prices").update({ active: false }).in("stripe_price_id", superseded);
      if (oldErr) throw new Error(`marking old prices inactive failed: ${oldErr.message}`);
    }
  }

  console.log("\nstripe_prices:");
  console.table(rows.map(({ stripe_price_id, tier, interval, product_kind }) => ({ stripe_price_id, tier, interval, product_kind })));
  console.log("\nAdd to .env.local / your host:");
  console.log(`STRIPE_PRICE_TOPUP_250=${top.price.id}`);
  console.log(`STRIPE_PORTAL_CONFIGURATION=${portalId}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
