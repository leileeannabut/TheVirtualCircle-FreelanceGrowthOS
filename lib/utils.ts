import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoney(cents: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function formatNumber(n: number) {
  return new Intl.NumberFormat("en-US").format(n);
}

/** Public URL for an object in a public Supabase Storage bucket (`bucket/path/to/file`). */
export function storagePublicUrl(path: string | null | undefined) {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${path}`;
}

function channels(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG 2.x relative luminance of a #RRGGBB colour (0 = black, 1 = white). */
export function luminance(hex: string) {
  const c = channels(hex);
  if (!c) return 0;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #RRGGBB colours (1 to 21). */
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white text, whichever has the higher contrast on the given background. */
export function readableForeground(hex: string) {
  if (!channels(hex)) return "#ffffff";
  return contrastRatio(hex, "#000000") > contrastRatio(hex, "#ffffff") ? "#000000" : "#ffffff";
}

/**
 * A version of `hex` that is readable as text on `bg`: returned unchanged when it already meets
 * `min` (4.5:1 = WCAG AA body text), otherwise darkened step by step until it does.
 * Lets a VA pick any accent (even yellow) without producing unreadable headings or links.
 */
export function accessibleTextColor(hex: string, bg = "#ffffff", min = 4.5) {
  const c = channels(hex);
  if (!c) return "#171717";
  for (let k = 1; k >= 0; k -= 0.04) {
    const shade = "#" + c.map((v) => Math.round(v * k).toString(16).padStart(2, "0")).join("");
    if (contrastRatio(shade, bg) >= min) return shade;
  }
  return "#171717";
}
