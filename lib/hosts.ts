/** Host classification shared by proxy.ts and URL builders. */
// Without the address settings a live build uses its Cloudflare address, never "localhost", for links and sign-in.
const CLOUDFLARE_HOST = "thevirtualcircle-freelancegrowthos.thevirtualcircle.workers.dev";
const DEFAULT_ROOT = process.env.NODE_ENV === "production" ? CLOUDFLARE_HOST : "localhost:3000";
export const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || DEFAULT_ROOT).toLowerCase();
// A *.workers.dev address cannot have an "app." subdomain, so there the dashboard shares the address.
export const APP_HOST = (
  process.env.NEXT_PUBLIC_APP_HOST || (ROOT_DOMAIN.endsWith(".workers.dev") ? ROOT_DOMAIN : `app.${ROOT_DOMAIN}`)
).toLowerCase();

/**
 * Single-host mode: the dashboard and the storefronts share one hostname. Used when
 * NEXT_PUBLIC_APP_HOST equals NEXT_PUBLIC_ROOT_DOMAIN, e.g. on a Cloudflare-issued
 * *.workers.dev address, which cannot have an `app.` subdomain.
 */
export const SINGLE_HOST = APP_HOST === ROOT_DOMAIN;

export type HostKind = "root" | "app" | "custom";

// Deploy-preview hostnames behave like the root domain, never like a VA's custom domain.
const PREVIEW_SUFFIXES = [".workers.dev", ".pages.dev", ".vercel.app"];

export function classifyHost(rawHost: string | null): { kind: HostKind; host: string } {
  const host = (rawHost ?? ROOT_DOMAIN).toLowerCase().replace(/^www\./, "");
  if (!SINGLE_HOST && (host === APP_HOST || host === `app.${ROOT_DOMAIN}`)) return { kind: "app", host };
  if (host === ROOT_DOMAIN || PREVIEW_SUFFIXES.some((s) => host.endsWith(s))) return { kind: "root", host };
  return { kind: "custom", host };
}

export const protocol = ROOT_DOMAIN.startsWith("localhost") ? "http" : "https";

/** Canonical public URL for a storefront: its verified custom domain, else root/slug. */
export function storefrontUrl(slug: string, customDomain?: string | null) {
  return customDomain ? `https://${customDomain}` : `${protocol}://${ROOT_DOMAIN}/${slug}`;
}

export function appUrl(path = "/") {
  return `${protocol}://${APP_HOST}${path}`;
}
