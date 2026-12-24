<p><img src="public/brand/tvc-mark.png" alt="The Virtual Circle" width="72"></p>

# The Virtual Circle · Freelance Growth OS

All-in-one growth engine for virtual assistants: a white-label storefront, funnels, a lead list, outreach from their own Gmail, e-signed contracts, invoices and a client portal.

- **Architecture, routing map, roadmap, risks:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Database schema + RLS:** [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql)
- **Deploying to Cloudflare:** [`docs/DEPLOY-CLOUDFLARE.md`](docs/DEPLOY-CLOUDFLARE.md)
- **Brand kit (logo, favicon, colours, white-label rules):** [`docs/brand/BRAND.md`](docs/brand/BRAND.md)
- **Funnel builder schema:** [`supabase/migrations/0002_funnels.sql`](supabase/migrations/0002_funnels.sql)
- **Onboarding + storefront editor RPCs:** [`0003_onboarding.sql`](supabase/migrations/0003_onboarding.sql), [`0004_storefront_editor.sql`](supabase/migrations/0004_storefront_editor.sql)
- **Free plan:** [`0007_free_plan_value.sql`](supabase/migrations/0007_free_plan_value.sql), then [`0008_free_plan.sql`](supabase/migrations/0008_free_plan.sql) as a separate query. Check: `scripts/test-free-plan.sql`
- **Leads, outreach, contracts, clients, invoices, portal:** [`0009_workspace_tools.sql`](supabase/migrations/0009_workspace_tools.sql). Check: `scripts/test-workspace-tools.sql`

## Run locally
```bash
cp .env.example .env.local        # fill in Supabase + Stripe keys
npm install
supabase db push                  # or apply every file in supabase/migrations in order with psql
npm run stripe:setup              # creates Stripe products/prices/portal config, fills stripe_prices; prints 2 env vars
npm run dev                       # http://localhost:3000/<slug>, http://app.localhost:3000/dashboard
```
Stripe webhooks locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`.
The AI onboarding copy uses any OpenAI-compatible endpoint (`AI_*` vars). Leave `AI_API_KEY` empty to use the built-in template copy.

**The Phase 1 path, end to end:** `/signup` → magic link or Google → `/onboarding` (7 questions → AI draft) → `/dashboard/storefront` (edit, publish) → `/dashboard/billing` (Checkout) → the storefront goes live at `/<slug>`.

For local custom-domain testing, set `NEXT_PUBLIC_ROOT_DOMAIN=localhost:3000` and `NEXT_PUBLIC_APP_HOST=app.localhost:3000`.

## Key files
| File | What it does |
|---|---|
| `proxy.ts` | Host-based routing: the app subdomain, the root domain + `/[slug]`, custom-domain rewrites, Supabase session refresh |
| `app/[slug]/page.tsx` | Public VA storefront (ISR, dynamic metadata, tier-gated "Powered by" badge, booking) |
| `app/[slug]/opengraph-image.tsx` | Per-VA social share card |
| `app/[slug]/actions.ts` | Booking server actions (slots + book) |
| `app/[slug]/f/[funnel]/[[...step]]/page.tsx` | Public funnel steps (sticky A/B variant, qualification routing, lead-magnet delivery) |
| `app/dashboard/funnels/**` | Funnel list + templates, flow designer with A/B results, block page editor with live preview |
| `lib/funnels/*` | Block schema, templates, runtime helpers, A/B statistics |
| `supabase/migrations/0002_funnels.sql` | Funnel tables, tier gates, public + builder RPCs |
| `app/dashboard/page.tsx` | VA overview: usage meters, pipeline, profile views, contracts |
| `app/api/webhooks/stripe/route.ts` | Subscription sync, entitlements, usage periods (idempotent) |
| `app/dashboard/{leads,outreach,contracts,clients,invoices,settings}` | The VA's working tools |
| `app/sign`, `app/portal`, `app/unsubscribe` | Pages for the VA's clients and leads, opened with a private link |
| `worker.mjs`, `app/api/cron/run`, `lib/outreach.ts` | The five-minute job that sends outreach through Gmail |
| `public/brand/*`, `app/icon.png`, `app/apple-icon.png`, `public/favicon.ico` | Platform logo + favicons |
| `app/[slug]/icon.tsx`, `app/[slug]/apple-icon.tsx` | White-label favicon (VA monogram) for storefronts + funnels |
| `components/brand/logo.tsx` | `<Logo>` / `<LogoMark>` for platform surfaces |
| `app/login`, `app/auth/callback`, `app/logout`, `lib/auth.ts` | Magic-link + Google sign-in, workspace bootstrap, safe `next` redirects |
| `app/onboarding/*`, `components/onboarding/wizard.tsx` | 7-step wizard → AI-generated headline, bio, 3 packages, first outreach sequence |
| `lib/onboarding/*`, `lib/ai/router.ts` | Question set, zod output schema, prompt, template fallback; JSON-mode LLM router with cost logging |
| `app/dashboard/storefront/*`, `components/storefront-editor/editor.tsx` | Storefront editor (profile, headshot, slug check, brand, packages, tools, hours, SEO, publish) |
| `app/dashboard/billing/*` | Plan picker (monthly/annual), Stripe Checkout, Customer Portal |
| `scripts/setup-stripe.mjs` | Idempotent Stripe catalog + portal setup, reads prices from the `plans` table |
| `lib/plans.ts` | Tier entitlements (mirrors the `plans` table) |
