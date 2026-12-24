// The platform Stripe webhook with a stand-in Stripe and database: late, out-of-order and failed events.
// Run: node --experimental-strip-types --no-warnings scripts/test-stripe-webhook.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stripe-"));
const src = fs.readFileSync("app/api/webhooks/stripe/route.ts", "utf8")
  .replace('"next/server"', '"./next.ts"').replace('"@/lib/stripe/server"', '"./world.ts"').replace('"@/lib/supabase/server"', '"./world.ts"');
fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
fs.writeFileSync(path.join(dir, "route.ts"), src);
fs.writeFileSync(path.join(dir, "next.ts"), "export const NextResponse = { json: (b: unknown, i?: ResponseInit) => Response.json(b, i) }; export type NextRequest = Request;");
fs.writeFileSync(path.join(dir, "world.ts"), `
export const W: any = { subs: {}, tables: { workspaces: [{ id: "w1", stripe_customer_id: "cus_1", plan_tier: "free", subscription_status: "active" }], subscriptions: [], stripe_events: [], stripe_prices: [{ stripe_price_id: "p1", product_kind: "subscription", tier: "growth", interval: "month" }] }, rpc: [], failWorkspace: false };
export const stripe: any = { webhooks: { constructEvent: (t: string) => JSON.parse(t) }, subscriptions: { retrieve: async (id: string) => structuredClone(W.subs[id]) } };
export const createSupabaseAdminClient = (): any => ({ rpc: async (n: string, a: any) => { W.rpc.push([n, a]); return { error: null }; }, from: (t: string) => {
  const f: ((r: any) => boolean)[] = []; let patch: any = null; const rows = () => W.tables[t].filter((r: any) => f.every((x) => x(r)));
  const run = () => { if (patch) { if (t === "workspaces" && W.failWorkspace) return { data: null, error: { message: "database down" } }; rows().forEach((r: any) => Object.assign(r, patch)); return { data: null, error: null }; } return { data: rows(), error: null }; };
  const q: any = { select: () => q, eq: (k: string, v: any) => (f.push((r) => r[k] === v), q), neq: (k: string, v: any) => (f.push((r) => r[k] !== v), q), is: (k: string, v: any) => (f.push((r) => (r[k] ?? null) === v), q),
    maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; }, update: (p: any) => (patch = p, q), then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
    insert: async (r: any) => { W.tables[t].push(r); return { error: null }; }, upsert: async (r: any) => { const o = W.tables[t].find((x: any) => x.id === r.id); o ? Object.assign(o, r) : W.tables[t].push(r); return { error: null }; } };
  return q; } });`);
const { W } = await import(pathToFileURL(path.join(dir, "world.ts")).href), { POST } = await import(pathToFileURL(path.join(dir, "route.ts")).href);
console.error = () => {};
let bad = 0, n = 0; const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) bad++; };
const send = async (type, object, id = "evt_" + ++n) => (await POST(new Request("https://x/", { method: "POST", headers: { "stripe-signature": "x" }, body: JSON.stringify({ id, type, data: { object } }) }))).status;
const sub = (id, status) => (W.subs[id] = { id, status, customer: "cus_1", metadata: {}, cancel_at_period_end: false, trial_end: null, items: { data: [{ price: { id: "p1" }, current_period_start: 1, current_period_end: 2 }] } });
const ws = W.tables.workspaces[0];
await send("customer.subscription.created", sub("first", "incomplete")); ok(ws.plan_tier === "free" && ws.subscription_status === "active", "a first payment that has not gone through leaves Free as it was");
await send("customer.subscription.updated", sub("first", "incomplete_expired"));
await send("customer.subscription.created", sub("old", "active")); await send("customer.subscription.created", sub("new", "active"));
await send("customer.subscription.deleted", sub("old", "canceled"));
ok(ws.subscription_status === "active", "an old subscription ending does not switch off the new one");
await send("customer.subscription.created", { ...W.subs.new, status: "incomplete" });
ok(ws.subscription_status === "active", "a late 'created' does not undo 'active'");
W.failWorkspace = true; const r = await send("customer.subscription.updated", sub("new", "past_due"), "evt_retry"); W.failWorkspace = false;
ok(r === 500 && ws.subscription_status === "active", "a save that fails is not marked done");
ok((await send("customer.subscription.updated", W.subs.new, "evt_retry")) === 200 && ws.subscription_status === "past_due", "Stripe's retry then saves it");
await send("customer.subscription.deleted", sub("new", "canceled")); ok(ws.plan_tier === "free" && ws.subscription_status === "active", "the last subscription ending returns the workspace to Free");
const topup = { id: "cs_1", mode: "payment", client_reference_id: "w1", customer: "cus_1", amount_total: 1900, metadata: { kind: "credit_topup", credits: "250" } };
await send("checkout.session.completed", { ...topup, payment_status: "unpaid" }); ok(!W.rpc.length, "an unpaid top-up adds nothing yet");
await send("checkout.session.async_payment_succeeded", { ...topup, payment_status: "paid" }); ok(W.rpc[0]?.[1].p_credits === 250, "credits arrive when the delayed payment does");
fs.rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
