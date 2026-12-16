import { monogramIcon } from "@/components/brand/monogram-icon";
import { getPublicStorefront } from "@/lib/storefront";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";
export const revalidate = 3600;

export default async function AppleIcon({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sf = await getPublicStorefront(slug).catch(() => null);
  return monogramIcon({ name: sf?.display_name ?? slug, accent: sf?.accent_color ?? "#0D1B2A", size: 180, radius: 0 });
}
