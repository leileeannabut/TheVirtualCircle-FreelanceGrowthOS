import { ImageResponse } from "next/og";
import { readableForeground } from "@/lib/utils";

/** White-label favicon: the VA's initials on their accent colour. */
export function monogramIcon({ name, accent, size, radius }: { name: string; accent: string; size: number; radius: number }) {
  const initials = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "•";
  const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#0D1B2A";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
                    background: color, color: readableForeground(color), borderRadius: radius,
                    fontSize: size * (initials.length > 1 ? 0.46 : 0.58), fontWeight: 700, letterSpacing: "-0.04em" }}>
        {initials}
      </div>
    ),
    { width: size, height: size },
  );
}
