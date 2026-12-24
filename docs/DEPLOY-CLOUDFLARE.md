# Deploying to Cloudflare

The app deploys to Cloudflare as a **Worker with static assets**, built by the OpenNext adapter
(`@opennextjs/cloudflare`). This is the route Cloudflare supports for full Next.js apps: classic
Pages hosting cannot run the server parts this app needs (the routing file, server actions, webhooks).
You still get the Pages experience: connect the GitHub repository once and every push to `main` deploys.

## 1. Connect the repository (one time)
1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository**.
2. Pick `leileeannabut/TheVirtualCircle-FreelanceGrowthOS`, branch `main`.
3. Settings:
   - Project name: `thevirtualcircle-freelancegrowthos` (must match `name` and `service` in `wrangler.jsonc`)
   - Build command: `npx opennextjs-cloudflare build` (may be left empty: the app then builds itself after the install)
   - Deploy command: `npx wrangler deploy`
4. Save and deploy.

## 2. Variables
`NEXT_PUBLIC_*` values are baked in at build time, so set them under **Settings → Build → Variables**.
Everything else is read at run time: set those under **Settings → Variables and Secrets** (as secrets).

| Variable | Where | Value |
|---|---|---|
| `NEXT_PUBLIC_ROOT_DOMAIN` | Build | Your address without `https://`, e.g. `thevirtualcircle-freelancegrowthos.<account>.workers.dev` or `thevirtualcircle.com` |
| `NEXT_PUBLIC_APP_HOST` | Build | Same value as the root domain on a `workers.dev` address (single-address mode). With your own domain: `app.thevirtualcircle.com` |
| `NEXT_PUBLIC_SITE_URL` | Build | `https://` + the root domain |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Build **and** runtime | From Supabase → Project settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime secret | Supabase service role key |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_TOPUP_250`, `STRIPE_PORTAL_CONFIGURATION` | Runtime secret | See `.env.example` |
| `AI_API_KEY` and the other `AI_*` values | Runtime | Optional. Without a key, onboarding uses template copy |

Until the Supabase values are set, the home page works and `/login` shows a plain
"Supabase is not configured yet" message.

## 3. Single-address mode and your own domain
A `workers.dev` address cannot have an `app.` subdomain, so when `NEXT_PUBLIC_APP_HOST` equals
`NEXT_PUBLIC_ROOT_DOMAIN` the dashboard, sign-in and storefronts all live on the one address
(`/dashboard`, `/login`, `/<slug>`).

With your own domain, add both `thevirtualcircle.com` and `app.thevirtualcircle.com` under
**Settings → Domains & Routes**, set the two variables accordingly and redeploy.

## 4. After the first deploy
- Supabase → Authentication → URL configuration: add `https://<app host>/auth/callback`.
- Supabase → SQL editor: run every file in `supabase/migrations` in order, each as its own query (`0008` fails if it is run together with `0007`).
- Stripe → Webhooks: point an endpoint at `https://<app host>/api/webhooks/stripe`.

- **Sign in with The Virtual Circle** (`lib/portal-login.ts`): apply migration `0005_portal_login.sql`. If this app is not
  at `thevirtualcircle-freelancegrowthos.<account>.workers.dev`, set `GROWTH_OS_URL` on the LMS Worker to `https://<app host>`.

## Local check
```bash
npm run cf:preview    # builds and serves the Worker at http://localhost:8787
```

## Notes
- Cloudflare builds with the Node version in `.node-version`. Its default (22.16) is too old for wrangler, which then
  refuses to deploy. If the build log shows another version, remove a `NODE_VERSION` build variable.
- No page cache is configured (`open-next.config.ts`), so storefront pages render on each request and
  edits appear at once. To cache them later, add an R2 or KV incremental cache (link in that file).
- The adapter reports that support for the Node-mode routing file (`proxy.ts`) is experimental on
  Cloudflare. It is tested here in Cloudflare's local runtime; re-check it after upgrading Next.js
  or the adapter.
