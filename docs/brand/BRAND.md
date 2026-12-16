# The Virtual Circle: brand kit

**The mark:** a glowing gold globe ringed by orbit lines, with a headset. It stands for remote talent connected to clients worldwide. The source artwork comes from the TheVirtualCircleLMS repository (`img/`).

## Assets
| File | Use |
|---|---|
| `public/brand/tvc-mark.png` | Round mark on a transparent background (160px). Used by `<Logo>` and `<LogoMark>` |
| `public/brand/tvc-mark-square.png` | Mark on its navy field (160px) |
| `public/brand/tvc-logo-stacked.jpg` | Full stacked logo with the serif wordmark (512px) |
| `public/brand/icon-192.png`, `icon-512.png` | App icon tiles (PWA manifest) |
| `app/icon.png`, `public/favicon.ico` (16/32/48), `app/apple-icon.png` | Platform favicons, picked up automatically |
| `app/opengraph-image.png` | Default social card for platform pages |

The source files are small rasters (160px and 512px). The 512px app icon and the share image are enlarged from them and are slightly soft. If you have the original artwork as an SVG or a 1024px+ PNG, replace these files with exports from it.

In the app, `<Logo>` renders the round mark beside the name set in League Spartan, so the wordmark stays sharp at any size.

## Colours
| Token | Hex | Role |
|---|---|---|
| `navy-900` | `#0D1B2A` | Primary: buttons, dark surfaces, headings |
| `navy-800` | `#1B263B` | Hover state, secondary dark surfaces |
| `brand-500` (gold) | `#C5A059` | Accent fills and calls to action on navy |
| `brand-300` (light gold) | `#E0A96D` | Eyebrow text and highlights on navy |
| `brand-700` | `#7D6128` | Gold as text or icons on light surfaces |
| `brand-600` | `#A07E3B` | Borders and focus rings |
| `brand-50` | `#FBF6EC` | Tinted backgrounds |
| Canvas / ink | `#F8F9FA` / `#24292F` | Page background and body text |

Tokens are defined in `app/globals.css` (`@theme`).

## Typography
- Headings: **League Spartan** (bold). Applied to `h1` to `h3` inside any element with the class `tvc`.
- Body: **Inter**.
- Both are self-hosted through `@fontsource-variable/*`, so builds need no font download.

## Colour contrast (WCAG 2.1)
Minimums: **4.5:1** for body text, **3:1** for large text, icons and control borders.

| Colour | On white | On navy `#0D1B2A` | Use for |
|---|---|---|---|
| Navy `#0D1B2A` | 17.39 ✓ | n/a | Text and buttons on light surfaces; white text on it is 17.39 ✓ |
| Gold `#C5A059` | 2.46 ✗ | 7.08 ✓ | Fills and text on navy only. Navy text on a gold button: 7.08 ✓ |
| Light gold `#E0A96D` | 2.09 ✗ | 8.34 ✓ | Text on navy only |
| `brand-600` `#A07E3B` | 3.79 (borders, large text) | 4.59 ✓ | Borders and focus rings |
| `brand-700` `#7D6128` | 5.81 ✓ | 2.99 ✗ | Gold-toned text and icons on light surfaces |
| Ink `#24292F` | 14.65 ✓ | n/a | Body text |

Rules that follow from the table:
- Never use gold `#C5A059` or light gold as text on white or the canvas. Use `brand-700`.
- On navy, use white, gold or light gold for text. Never `brand-700` or darker.
- UI greys: `neutral-500` is the lightest grey allowed for text.

### VA accent colours (storefronts and funnels)
A VA can pick any accent, so contrast is computed, not assumed (`lib/utils.ts`):
- `--accent`: the colour as chosen. Used for fills, borders and decorative shapes.
- `--accent-fg`: black or white, whichever has the higher contrast on the accent (`readableForeground`). Used for button labels. Always at least 4.58:1.
- `--accent-text`: the accent darkened until it reaches 4.5:1 on white (`accessibleTextColor`). Used wherever the accent is text or an icon on a light surface. Example: yellow `#FACC15` becomes `#8C720C`.

## Rules
- Keep clear space around the mark equal to a quarter of its width.
- Do not recolour, stretch or add effects to the globe.
- On light backgrounds use the round mark; on navy, either version works.

## White-label rule (important)
The Virtual Circle brand appears **only on platform surfaces**: the marketing site, `app.` dashboard, auth, platform emails, and the Starter-tier "Powered by" footer badge.

A VA's storefront, funnels, signing pages and client portal **never** show the platform logo or favicon:
- `app/[slug]/icon.tsx` and `apple-icon.tsx` generate a favicon from the VA's initials in their accent colour. This overrides the platform icons for every page under `/[slug]`, funnels included.
- `proxy.ts` returns 404 for platform icon and manifest files on custom domains.
- The PWA manifest is linked only from the dashboard layout.
