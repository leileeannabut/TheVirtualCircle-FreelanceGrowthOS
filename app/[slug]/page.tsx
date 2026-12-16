import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import {
  DEFAULT_SECTION_ORDER, FONT_STACKS, getPublicStorefront, toSafeVideoEmbed,
  type PublicStorefront, type SectionKind,
} from "@/lib/storefront";
import { storefrontUrl } from "@/lib/hosts";
import { accessibleTextColor, readableForeground } from "@/lib/utils";
import { BookingProvider } from "@/components/storefront/booking-widget";
import { StorefrontHero } from "@/components/storefront/hero";
import { VideoIntro } from "@/components/storefront/video-intro";
import { ToolsGrid } from "@/components/storefront/tools-grid";
import { PackagesSection } from "@/components/storefront/packages-section";
import { PortfolioSection } from "@/components/storefront/portfolio-section";
import { TestimonialsSection } from "@/components/storefront/testimonials-section";
import { BookingCta } from "@/components/storefront/booking-cta";
import { PoweredByBadge } from "@/components/storefront/powered-by-badge";
import { ViewBeacon } from "@/components/storefront/view-beacon";

type Props = { params: Promise<{ slug: string }> };

// ISR: storefronts are rendered on first request, cached, and refreshed every 5 minutes.
// Dashboard edits call revalidatePath(`/${slug}`) for instant updates.
export const revalidate = 300;
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const sf = await getPublicStorefront(slug);
  if (!sf) return { title: "Not found", robots: { index: false } };

  const title = sf.seo_title ?? `${sf.display_name} — ${sf.headline}`;
  const description =
    sf.seo_description ?? sf.value_proposition ?? `Work with ${sf.display_name}. Book a free discovery call.`;
  const canonical = storefrontUrl(sf.slug, sf.custom_domain);

  // og:image / twitter:image are injected automatically by ./opengraph-image.tsx
  return {
    title,
    description,
    metadataBase: new URL(canonical),
    alternates: { canonical },
    openGraph: { type: "profile", url: canonical, title, description, siteName: sf.display_name },
    twitter: { card: "summary_large_image", title, description },
    robots: { index: true, follow: true },
  };
}

export default async function StorefrontPage({ params }: Props) {
  const { slug } = await params;
  const sf = await getPublicStorefront(slug);
  if (!sf) notFound();

  const fonts = FONT_STACKS[sf.font_preset];
  const themeVars = {
    "--accent": sf.accent_color,
    "--accent-fg": readableForeground(sf.accent_color),
    "--accent-text": accessibleTextColor(sf.accent_color),
    "--font-heading": fonts.heading,
    "--font-body": fonts.body,
  } as CSSProperties;

  const order: { kind: SectionKind; heading: string | null }[] =
    sf.sections.length > 0 ? sf.sections : DEFAULT_SECTION_ORDER.map((kind) => ({ kind, heading: null }));

  return (
    <BookingProvider
      storefrontId={sf.id}
      displayName={sf.display_name}
      durationMin={sf.booking_duration_min}
      timezone={sf.timezone}
      enabled={sf.booking_enabled}
      packages={sf.packages.map((p) => ({ id: p.id, name: p.name }))}
    >
      <div style={themeVars} className="min-h-screen bg-white text-neutral-900 [font-family:var(--font-body)]">
        <main>
          {order.map(({ kind, heading }) => (
            <Section key={kind} kind={kind} heading={heading} sf={sf} />
          ))}
        </main>

        <footer className="border-t border-neutral-200 py-10">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-6 text-sm text-neutral-500 sm:flex-row sm:justify-between">
            <p>© {new Date().getFullYear()} {sf.display_name}. All rights reserved.</p>
            {sf.show_powered_by && <PoweredByBadge referrerSlug={sf.slug} />}
          </div>
        </footer>
      </div>
      <ViewBeacon storefrontId={sf.id} />
    </BookingProvider>
  );
}

function Section({ kind, heading, sf }: { kind: SectionKind; heading: string | null; sf: PublicStorefront }) {
  switch (kind) {
    case "hero":
      return <StorefrontHero sf={sf} />;
    case "video": {
      const embed = toSafeVideoEmbed(sf.video_url);
      return embed ? <VideoIntro embedUrl={embed} heading={heading} name={sf.display_name} /> : null;
    }
    case "tools":
      return sf.tools.length ? <ToolsGrid tools={sf.tools} heading={heading} /> : null;
    case "packages":
      return sf.packages.length ? <PackagesSection packages={sf.packages} heading={heading} /> : null;
    case "portfolio":
      return sf.portfolio.length ? <PortfolioSection items={sf.portfolio} heading={heading} /> : null;
    case "testimonials":
      return sf.testimonials.length ? <TestimonialsSection items={sf.testimonials} heading={heading} /> : null;
    case "booking":
      return sf.booking_enabled ? <BookingCta name={sf.display_name} heading={heading} /> : null;
    default:
      return null;
  }
}
