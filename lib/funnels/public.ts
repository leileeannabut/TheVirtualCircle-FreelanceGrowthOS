import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { createSupabasePublicClient } from "@/lib/supabase/server";
import type { PublicStorefront } from "@/lib/storefront";
import type { StepSettings } from "./blocks";

export const VISITOR_COOKIE = "tvc_vid";

export type FunnelStepKind = "landing" | "optin" | "lead_magnet" | "application" | "booking" | "checkout" | "thank_you";

export interface PublicFunnelVariant { id: string; label: string; weight: number; content: unknown }
export interface PublicFunnelStep {
  id: string; slug: string; kind: FunnelStepKind; name: string; position: number;
  settings: StepSettings; variants: PublicFunnelVariant[];
}
export interface PublicFunnel {
  id: string; slug: string; name: string; goal: string;
  seo_title: string | null; seo_description: string | null; has_lead_magnet: boolean;
  storefront: Pick<PublicStorefront, "id" | "slug" | "display_name" | "headline" | "accent_color" | "font_preset" |
    "timezone" | "booking_enabled" | "booking_duration_min" | "show_powered_by" | "custom_domain"> & {
    packages: (PublicStorefront["packages"][number] & { deposit_percent: number })[];
  };
  steps: PublicFunnelStep[];
}

export const getPublicFunnel = cache(async (storefrontSlug: string, funnelSlug: string): Promise<PublicFunnel | null> => {
  if (!/^[a-z0-9-]{1,40}$/i.test(storefrontSlug) || !/^[a-z0-9-]{1,40}$/i.test(funnelSlug)) return null;
  const { data, error } = await createSupabasePublicClient()
    .rpc("get_public_funnel", { p_storefront_slug: storefrontSlug.toLowerCase(), p_funnel_slug: funnelSlug.toLowerCase() });
  if (error) throw new Error(`get_public_funnel failed: ${error.message}`);
  return (data as PublicFunnel | null) ?? null;
});

/** Visitor id is set by proxy.ts on every funnel path. */
export async function getVisitorId() {
  const v = (await cookies()).get(VISITOR_COOKIE)?.value;
  return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
}

/**
 * Sticky, weighted A/B assignment: hash(visitor, step) → bucket. Same visitor
 * always sees the same variant, with no extra storage and no flicker.
 */
export function pickVariant(variants: PublicFunnelVariant[], visitorId: string | null, stepId: string) {
  const live = variants.filter((v) => v.weight > 0);
  if (live.length <= 1 || !visitorId) return live[0] ?? null;
  const total = live.reduce((s, v) => s + v.weight, 0);
  const bucket = createHash("sha256").update(`${visitorId}:${stepId}`).digest().readUInt32BE(0) % total;
  let acc = 0;
  for (const v of live) { acc += v.weight; if (bucket < acc) return v; }
  return live[live.length - 1]!;
}

/** `/f` on a custom domain (proxy rewrote it), `/<slug>/f` on the platform domain. */
export async function funnelBasePath(storefrontSlug: string, funnelSlug: string) {
  const onCustomDomain = (await headers()).get("x-storefront-slug") === storefrontSlug;
  return onCustomDomain ? `/f/${funnelSlug}` : `/${storefrontSlug}/f/${funnelSlug}`;
}

/**
 * settings.next wins; otherwise the next step by position, skipping steps that are only
 * reachable as a qualification branch (another step's `qualify.onFail`). Null at the end.
 */
export function nextStepSlug(funnel: PublicFunnel, step: PublicFunnelStep): string | null {
  const explicit = step.settings?.next;
  if (explicit && funnel.steps.some((s) => s.slug === explicit)) return explicit;
  if (step.kind === "thank_you") return null;
  const branchOnly = new Set(funnel.steps.flatMap((s) => (s.settings?.qualify ? [s.settings.qualify.onFail] : [])));
  return funnel.steps
    .filter((s) => s.position > step.position && !branchOnly.has(s.slug))
    .sort((a, b) => a.position - b.position)[0]?.slug ?? null;
}
