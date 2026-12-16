import { ImageResponse } from "next/og";
import { getPublicStorefront } from "@/lib/storefront";
import { readableForeground, storagePublicUrl } from "@/lib/utils";

export const alt = "Virtual assistant profile";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 3600;

/** Per-slug social card: headshot + name + headline + value prop, in the VA's accent color. */
export default async function OgImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sf = await getPublicStorefront(slug);
  const accent = sf?.accent_color ?? "#0D1B2A";
  const headshot = storagePublicUrl(sf?.headshot_path);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#ffffff", fontFamily: "sans-serif" }}>
        <div style={{ width: 24, height: "100%", background: accent }} />
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 72px", gap: 56 }}>
          {headshot && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={headshot} width={300} height={300} alt=""
                 style={{ borderRadius: 9999, objectFit: "cover", border: `8px solid ${accent}` }} />
          )}
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ fontSize: 64, fontWeight: 700, color: "#0a0a0a", lineHeight: 1.1 }}>
              {sf?.display_name ?? "Virtual Assistant"}
            </div>
            <div style={{ fontSize: 34, color: accent, marginTop: 16, lineHeight: 1.25 }}>
              {sf?.headline ?? ""}
            </div>
            {sf?.value_proposition && (
              <div style={{ fontSize: 26, color: "#525252", marginTop: 24, lineHeight: 1.4 }}>
                {sf.value_proposition.length > 140 ? `${sf.value_proposition.slice(0, 137)}…` : sf.value_proposition}
              </div>
            )}
            <div style={{ display: "flex", marginTop: 40 }}>
              <div style={{ background: accent, color: readableForeground(accent), fontSize: 24,
                            padding: "12px 28px", borderRadius: 9999 }}>
                Book a free discovery call →
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
