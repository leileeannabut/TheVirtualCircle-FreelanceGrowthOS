import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { parseBlocksForRender } from "@/lib/funnels/blocks";
import {
  funnelBasePath, getPublicFunnel, getVisitorId, nextStepSlug, pickVariant,
} from "@/lib/funnels/public";
import { FONT_STACKS } from "@/lib/storefront";
import { storefrontUrl } from "@/lib/hosts";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { accessibleTextColor, readableForeground } from "@/lib/utils";
import { BookingProvider } from "@/components/storefront/booking-widget";
import { PoweredByBadge } from "@/components/storefront/powered-by-badge";
import { BlockRenderer } from "@/components/funnels/block-renderer";
import { FunnelViewBeacon } from "@/components/funnels/funnel-view-beacon";

type Props = { params: Promise<{ slug: string; funnel: string; step?: string[] }> };

async function resolve(props: Props) {
  const { slug, funnel: funnelSlug, step } = await props.params;
  if (step && step.length > 1) return null;
  const funnel = await getPublicFunnel(slug, funnelSlug);
  if (!funnel || !funnel.steps?.length) return null;
  const stepSlug = step?.[0]?.toLowerCase();
  const current = stepSlug ? funnel.steps.find((s) => s.slug === stepSlug) : funnel.steps[0];
  return current ? { funnel, current } : null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const r = await resolve(props);
  if (!r) return { title: "Not found", robots: { index: false } };
  const { funnel, current } = r;
  const sf = funnel.storefront;
  const home = storefrontUrl(sf.slug, sf.custom_domain);
  const isEntry = current.id === funnel.steps[0]!.id;
  const title = funnel.seo_title ?? `${funnel.name} · ${sf.display_name}`;
  const description = funnel.seo_description ?? sf.headline;
  return {
    title, description,
    // Only the entry step is indexable; deeper steps (forms, thank-you pages) are not.
    robots: { index: isEntry, follow: isEntry },
    openGraph: { title, description, images: [`${home}/opengraph-image`] },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function FunnelStepPage(props: Props) {
  const r = await resolve(props);
  if (!r) notFound();
  const { funnel, current } = r;
  const sf = funnel.storefront;

  const visitorId = await getVisitorId();
  const variant = pickVariant(current.variants, visitorId, current.id);
  if (!variant) notFound();

  const base = await funnelBasePath(sf.slug, funnel.slug);
  const next = nextStepSlug(funnel, current);
  const nextHref = next ? `${base}/${next}` : null;

  // Lead-magnet delivery: short-lived signed URL, only for visitors who opted in to this funnel.
  let leadMagnetUrl: string | null = null;
  if (current.kind === "lead_magnet" && funnel.has_lead_magnet && visitorId) {
    const admin = createSupabaseAdminClient();
    const { data } = await admin.rpc("get_lead_magnet_for_visitor", { p_funnel: funnel.id, p_visitor: visitorId });
    const lm = (data as { file_path: string | null; external_url: string | null }[] | null)?.[0];
    if (lm?.file_path) {
      const [bucket, ...rest] = lm.file_path.split("/");
      const signed = await admin.storage.from(bucket!).createSignedUrl(rest.join("/"), 3600);
      leadMagnetUrl = signed.data?.signedUrl ?? null;
    } else leadMagnetUrl = lm?.external_url ?? null;
  }

  const fonts = FONT_STACKS[sf.font_preset];
  const theme = {
    "--accent": sf.accent_color, "--accent-fg": readableForeground(sf.accent_color), "--accent-text": accessibleTextColor(sf.accent_color),
    "--font-heading": fonts.heading, "--font-body": fonts.body,
  } as CSSProperties;

  // Progress shows the main path only (branch-only steps excluded).
  const branchOnly = new Set(funnel.steps.flatMap((s) => (s.settings?.qualify ? [s.settings.qualify.onFail] : [])));
  const path = funnel.steps.filter((s) => !branchOnly.has(s.slug));
  const idx = path.findIndex((s) => s.id === current.id);

  return (
    <BookingProvider
      storefrontId={sf.id} displayName={sf.display_name} durationMin={sf.booking_duration_min}
      timezone={sf.timezone} enabled={sf.booking_enabled}
      packages={sf.packages.map((p) => ({ id: p.id, name: p.name }))}
      funnel={{ stepId: current.id, variantId: variant.id, nextHref }}
    >
      <div style={theme} className="flex min-h-screen flex-col bg-white text-neutral-900 [font-family:var(--font-body)]">
        {/* Distraction-free: no site nav, one goal per page. */}
        <header className="border-b border-neutral-100">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-6 py-4 text-sm">
            <span className="font-semibold">{sf.display_name}</span>
            {idx >= 0 && path.length > 1 && (
              <span className="flex items-center gap-2 text-neutral-500" aria-label={`Step ${idx + 1} of ${path.length}`}>
                {path.map((s, i) => (
                  <span key={s.id} className={i <= idx ? "h-1.5 w-6 rounded-full bg-[var(--accent)]" : "h-1.5 w-6 rounded-full bg-neutral-200"} />
                ))}
              </span>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-12 sm:py-16">
          <BlockRenderer
            blocks={parseBlocksForRender(variant.content)}
            ctx={{ mode: "live", nextHref, stepId: current.id, variantId: variant.id, storefrontSlug: sf.slug,
                   funnelSlug: funnel.slug, leadMagnetUrl, packages: sf.packages }}
          />
        </main>
        {sf.show_powered_by && (
          <footer className="py-8 text-center"><PoweredByBadge referrerSlug={sf.slug} /></footer>
        )}
      </div>
      <FunnelViewBeacon stepId={current.id} variantId={variant.id} />
    </BookingProvider>
  );
}
