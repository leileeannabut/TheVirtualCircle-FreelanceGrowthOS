import "server-only";
import { cache } from "react";
import { createSupabasePublicClient } from "@/lib/supabase/server";
export { toSafeVideoEmbed } from "@/lib/video";

export type SectionKind = "hero" | "video" | "tools" | "packages" | "portfolio" | "testimonials" | "booking" | "faq";

export interface PublicStorefront {
  id: string;
  slug: string;
  display_name: string;
  headline: string;
  value_proposition: string | null;
  bio: string | null;
  location: string | null;
  headshot_path: string | null;
  video_url: string | null;
  accent_color: string;
  font_preset: "modern" | "classic" | "editorial" | "friendly";
  timezone: string;
  booking_enabled: boolean;
  booking_duration_min: number;
  seo_title: string | null;
  seo_description: string | null;
  show_powered_by: boolean;
  custom_domain: string | null;
  sections: { kind: SectionKind; heading: string | null; settings: Record<string, unknown> }[];
  packages: {
    id: string; name: string; description: string | null;
    billing: "hourly" | "monthly_retainer" | "one_time";
    hours_per_month: number | null; price_cents: number; currency: string;
    features: string[]; is_featured: boolean;
  }[];
  tools: { slug: string; name: string; category: string; icon_path: string | null }[];
  portfolio: {
    id: string; title: string; client_label: string | null; summary: string;
    outcome_metric: string | null; image_path: string | null; url: string | null;
  }[];
  testimonials: {
    id: string; author_name: string; author_title: string | null; company: string | null;
    quote: string; avatar_path: string | null; rating: number | null;
  }[];
}

/**
 * One RPC round-trip; React `cache` dedupes the call between generateMetadata,
 * the page and the OG image within a single render.
 */
export const getPublicStorefront = cache(async (slug: string): Promise<PublicStorefront | null> => {
  if (!/^[a-z0-9-]{3,40}$/i.test(slug)) return null;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return null; // no database connected yet: "not found", not an error page
  const supabase = createSupabasePublicClient();
  const { data, error } = await supabase.rpc("get_public_storefront", { p_slug: slug.toLowerCase() });
  if (error) throw new Error(`get_public_storefront failed: ${error.message}`);
  return (data as PublicStorefront | null) ?? null;
});

/** Default order when the VA hasn't customised sections yet. */
export const DEFAULT_SECTION_ORDER: SectionKind[] = [
  "hero", "video", "tools", "packages", "portfolio", "testimonials", "booking",
];

export const FONT_STACKS: Record<PublicStorefront["font_preset"], { heading: string; body: string }> = {
  modern:    { heading: "ui-sans-serif, system-ui, 'Segoe UI', Roboto, sans-serif", body: "ui-sans-serif, system-ui, 'Segoe UI', Roboto, sans-serif" },
  classic:   { heading: "Georgia, 'Times New Roman', serif",                          body: "ui-sans-serif, system-ui, sans-serif" },
  editorial: { heading: "'Iowan Old Style', 'Palatino Linotype', Palatino, serif",   body: "'Iowan Old Style', 'Palatino Linotype', Palatino, serif" },
  friendly:  { heading: "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif", body: "ui-sans-serif, system-ui, sans-serif" },
};
