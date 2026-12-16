/** Host classification shared by proxy.ts and URL builders. */
export const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000").toLowerCase();
export const APP_HOST = (process.env.NEXT_PUBLIC_APP_HOST ?? `app.${ROOT_DOMAIN}`).toLowerCase();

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

const protocol = ROOT_DOMAIN.startsWith("localhost") ? "http" : "https";

/** Canonical public URL for a storefront: its verified custom domain, else root/slug. */
export function storefrontUrl(slug: string, customDomain?: string | null) {
  return customDomain ? `https://${customDomain}` : `${protocol}://${ROOT_DOMAIN}/${slug}`;
}

export function appUrl(path = "/") {
  return `${protocol}://${APP_HOST}${path}`;
}
