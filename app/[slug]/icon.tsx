import { monogramIcon } from "@/components/brand/monogram-icon";
import { getPublicStorefront } from "@/lib/storefront";

// Overrides the platform favicon for every storefront and funnel page under /[slug]
// (and on the VA's custom domain): clients never see The Virtual Circle's icon.
export const size = { width: 64, height: 64 };
export const contentType = "image/png";
export const revalidate = 3600;

export default async function Icon({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sf = await getPublicStorefront(slug).catch(() => null);
  return monogramIcon({ name: sf?.display_name ?? slug, accent: sf?.accent_color ?? "#0D1B2A", size: 64, radius: 14 });
}
