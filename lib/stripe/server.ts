import "server-only";
import Stripe from "stripe";

let client: Stripe | null = null;

/** Created on first use so `next build` (and CI without secrets) never needs STRIPE_SECRET_KEY. */
export function getStripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    client = new Stripe(key, { appInfo: { name: "The Virtual Circle" } });
  }
  return client;
}

/** Drop-in handle: `stripe.checkout.sessions.create(...)` resolves the client lazily. */
export const stripe = new Proxy({} as Stripe, {
  get: (_target, prop) => Reflect.get(getStripe(), prop),
});
