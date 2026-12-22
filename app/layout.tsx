import { ROOT_DOMAIN, protocol } from "@/lib/hosts";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/league-spartan";
import "./globals.css";

// Platform defaults. icon.png, favicon.ico, apple-icon.png and opengraph-image.png in /app are
// picked up automatically; app/[slug]/icon.tsx replaces them on white-label storefronts.
// The setting may be typed with or without "https://".
const site = (process.env.NEXT_PUBLIC_SITE_URL || ROOT_DOMAIN).trim();
const SITE_URL = /^https?:\/\//i.test(site) ? site : `${protocol}://${site}`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "The Virtual Circle", template: "%s" },
  applicationName: "The Virtual Circle",
  description: "The all-in-one growth engine for virtual assistants.",
};

export const viewport: Viewport = { themeColor: "#0D1B2A" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
