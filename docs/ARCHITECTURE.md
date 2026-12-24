# The Virtual Circle — Architecture & Build Plan

The All-in-One Autonomous VA Growth Engine: a multi-tenant SaaS in which each Virtual Assistant gets a white-label storefront, funnels, a lead list, outreach, native e-contracts and a client portal.

> **What is built today (this wins where the plan below says something else)**
> - **Leads** are the VA's own: bookings, funnels, by hand, CSV import. There is no lead search, no credits and no top-up. The credit tables and their webhook code are unused.
> - **Outreach** goes through the VA's own Gmail with the `gmail.send` permission only, so replies are not read: the VA presses "They replied". No Microsoft mailboxes, inbox or AI icebreakers.
> - **Client payments** go straight to the VA (PayPal, Wise, GCash, bank). The VA marks them received. No Stripe Connect and no platform fee.
> - **Contracts**: draft, sign, private link, client signs, record of every step (`/sign/[token]`). The VA sends the link.
> - **Client portal** is one private link per client (`/portal/[token]`), not a login. Hours, tasks, links, invoices.
> - **Jobs**: one Cloudflare cron every five minutes calls `/api/cron/run`. No Vercel Cron, no `verify-domains`: a VA presses "Check now".
> - **Not built**: booking confirmation emails, team members, Google Calendar sync.
> - Code: `supabase/migrations/0009_workspace_tools.sql`, `app/dashboard/*`, `lib/outreach.ts`, `worker.mjs`.

| Layer | Choice | Why |
|---|---|---|
| Web | Next.js 16 (App Router, RSC, Server Actions, `proxy.ts`), TypeScript, Tailwind v4, shadcn/ui, Lucide | One deployable for the dashboard, the storefronts and the APIs. Storefronts use ISR. |
| Data | Supabase Postgres + Auth + Storage + Vault + pg_cron | RLS gives tenant isolation inside the database. pg_cron runs the credit drips. |
| Hosting | Vercel (wildcard + custom domains via the Domains API) | Automatic TLS on VA custom domains. |
| Billing | Stripe Billing (platform) + Stripe Connect Express (VA → client) | Platform fee is taken with `application_fee_amount`. |
| AI | LLM router: a small fast model by default, a larger model for contracts | Cost is metered per call in `ai_generations.cost_micros`. |
| Enrichment | Provider waterfall (cache → cheapest provider → fallback) | Cache hits cost us nothing, which protects margin. |
| Email | The VA's own Google/Microsoft mailbox through OAuth | Each VA's sender reputation is isolated. The platform domain never sends cold mail. |

---

## 1. Multi-tenant model and schema

Full DDL: [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql) (core) and [`0002_funnels.sql`](../supabase/migrations/0002_funnels.sql) (funnel builder). It was tested on Postgres 16 with credit drips, top-ups, overdraft, upgrade proration, booking and double-booking, badge gating, the audit hash chain and RLS isolation.

### Isolation strategy
- **The tenant is a `workspace`.** Users join workspaces through `workspace_members` (roles: owner/admin/member). Agency = 1 workspace, up to 5 storefronts, several members.
- **Every tenant row carries `workspace_id`.** RLS applies `is_workspace_member(workspace_id)` everywhere. Even a bug in app code cannot read another tenant's rows.
- **Three classes of table:**
  - **read/write** for members: storefront content, leads, campaigns, contracts.
  - **read-only** for members: subscriptions, usage, the credit ledger, signatures, audit events, invoices. Writes happen only inside `SECURITY DEFINER` functions or the service-role webhooks.
  - **service-role only** (RLS on, no policies): the shared `lead_companies`/`lead_contacts` pool, `stripe_events`, `stripe_prices`.
- **Anonymous visitors never query tables.** They call whitelisted RPCs: `get_public_storefront`, `resolve_custom_domain` and `get_available_slots`. `book_discovery_call` runs server-side.
- **Entitlements are written only by the webhook.** `workspaces.plan_tier` and `subscription_status` have no client UPDATE grant. Everything gated reads them live: the badge, custom domain resolution, storefront visibility, campaign/contract/storefront limits and the Connect fee.
- **Free plan.** A new workspace is `free` + `active`: one published storefront with packages and booking, with the badge, and no credits, email, AI or published funnels. When the last subscription ends, the webhook puts the workspace back on Free and `apply_free_plan()` switches off the rest without deleting it. "Paying" is `hasPaidPlan()`, never the status alone.

### Entity map
```
auth.users ─ profiles ─< workspace_members >─ workspaces ─┬─ subscriptions, usage_periods ─< credit_drips
                                                          ├─ credit_balances, credit_ledger (append-only), credit_topups
                                                          ├─ storefronts ─┬─ custom_domains (1:1)
                                                          │               ├─ funnels ─< funnel_steps ─< funnel_step_variants (A/B, block JSON)
                                                          │               │     ├─ funnel_events (view/submit/book; 1 view per visitor per step)
                                                          │               │     ├─ funnel_submissions (answers, qualified) → leads
                                                          │               │     └─ nurture_campaign_id → campaigns,  lead_magnet_id → lead_magnets
                                                          │               ├─ storefront_sections / service_packages / portfolio_items / testimonials
                                                          │               ├─ storefront_tools >─ tools (global catalog)
                                                          │               ├─ availability_rules / availability_overrides ─ bookings (gist no-overlap)
                                                          │               └─ storefront_views → storefront_daily_stats
                                                          ├─ icp_profiles
                                                          ├─ leads ─┬─ lead_reveals (1 charge per contact) → lead_contacts (global pool) → lead_companies
                                                          │         ├─ lead_stage_history (trigger), lead_activities
                                                          │         └─ campaign_enrollments >─ campaigns ─< campaign_steps
                                                          ├─ mailboxes ─< messages ─< message_events   (unified inbox)
                                                          ├─ suppressions (+ platform-wide rows with workspace_id NULL)
                                                          ├─ ai_generations (cost + quota metering)
                                                          ├─ clients ─< client_users (portal logins)
                                                          ├─ contracts ─┬─ contract_versions (immutable, sha256)
                                                          │             ├─ contract_signers (hashed magic-link tokens)
                                                          │             ├─ signatures (immutable; ESIGN consent, intent, doc hash, IP hash)
                                                          │             └─ contract_audit_events (hash-chained, append-only)
                                                          ├─ engagements ─< time_entries / deliverables / shared_links
                                                          └─ connect_accounts ─< invoices ─< invoice_line_items, payments
```

### Credit engine (margin guardrails)
| Mechanism | Implementation |
|---|---|
| Weekly drip | When a period opens, `open_usage_period()` writes `ceil(days/7)` tranches (Starter: 38/38/37/37) and releases #1 immediately. `release_due_drips()` runs hourly on pg_cron. |
| No Day-1 burn | Unreleased tranches can't be spent. Monthly credits expire when the period ends (a `period_expire` ledger row). |
| Rollover top-ups | $19 → 250 credits in the `rollover` bucket, which never expires. Spending draws from `monthly` first, then `rollover`. |
| No overdraft or races | The `credit_balances` row is locked with `FOR UPDATE`, plus `CHECK (>= 0)`. Every mutation carries an idempotency key. |
| Never charge twice | `lead_reveals UNIQUE (workspace_id, contact_id)`. |
| Annual plans | Stripe bills yearly, but quotas reset monthly. `roll_annual_usage_periods()` runs daily. |
| Upgrades | `grant_upgrade_delta()` grants the pro-rated (new − old) quota right away and lifts the email/AI caps. |
| Soft limits | Triggers enforce storefronts (Free 1, then 1/1/5), active campaigns (Starter: 1) and active contracts (Starter: 3). `meter_usage()` enforces email and AI quotas. "Unlimited" AI has a fair-use soft cap (`AI_FAIR_USE_SOFT_CAP`). |
| Unit economics | Each reveal stores `provider_cost_micros` and `served_from_cache`. Each AI call stores `cost_micros`. Build a per-tenant gross-margin report from these on day one. |

---

## 2. Built-in funnel builder

The storefront is the VA's brochure. **Funnels** are the conversion engine: distraction-free, multi-step pages on the VA's own domain, each built for one goal. They're edited in the dashboard, tested with A/B variants, and connected to the CRM and outreach engine.

```
 Outreach email / social / ad ──▶  janedoe.com/f/application
                                        │
   ┌────────────┐   ┌──────────────┐  qualified   ┌──────────┐   ┌────────────┐
   │ Video pitch│──▶│ Application  │─────────────▶│ Booking  │──▶│ Confirmed  │
   │  (landing) │   │ (form + rules)│              │(scheduler)│   │ (thank-you)│
   └────────────┘   └──────┬───────┘              └──────────┘   └────────────┘
                           │ not qualified
                           ▼
                    ┌────────────┐      every opt-in → CRM lead (source: funnel)
                    │  Not yet   │──▶   + auto-enrolled in the funnel's nurture sequence
                    └────────────┘
```

| Piece | How it works |
|---|---|
| **Templates** (`lib/funnels/templates.ts`) | Four proven funnels, launched in one click as drafts with the VA's name filled in. **Discovery call**: landing → book → confirmed. **Lead magnet → nurture**: opt-in → download. **Application**: video → qualifying form → book, or the "not yet" branch. **Productized offer**: sales page → checkout → onboarding. |
| **Pages = typed blocks** (`lib/funnels/blocks.ts`) | Eyebrow, headline, paragraph, bullets, image, video, testimonial, form, button, booking, package offer, lead-magnet download. One Zod schema validates editor saves *and* public renders. There's no raw HTML, so a VA can't inject script. |
| **Page editor** | Block list with inline settings, reorder, add/remove, a form-field builder, and a live preview in the VA's accent colour and font. `name`/`email` fields are locked because they map to the CRM lead. |
| **Flow designer** | Steps shown as cards with unique visitors and conversion, qualification branches drawn as dashed side paths, and A/B results per step. |
| **Qualification routing** | Step `settings.qualify` = rules like `budget ∈ {$1,500–$3,000, $3,000+}`. Rules are evaluated **server-side** against the published form definition. Unqualified visitors go to `onFail`, so the VA's calendar only gets good-fit calls. |
| **A/B testing** (Growth+) | Sticky weighted assignment: `hash(visitor, step)` picks the variant, so there's no flicker and nothing extra to store. A two-proportion z-test calls a winner only at 95% confidence with ≥ 50 visitors per arm. "Send 100% to winner" pauses the loser and keeps its history. |
| **CRM + nurture hand-off** | `submit_funnel_step()` runs in one transaction: upsert the lead (source `funnel`), save answers to the timeline, record the conversion, then enrol in the nurture campaign. Suppressed addresses are skipped. Outreach campaigns can also point at a funnel (`campaigns.landing_funnel_id`). |
| **Lead magnets** | The file sits in a private bucket. A 1-hour signed URL is issued only to a visitor who opted in to *that* funnel. |
| **Analytics integrity** | A first-party `tvc_vid` cookie (set in `proxy.ts`, no PII) gives unique-visitor counts with one view per visitor per step. Only views come from the browser. Submits and bookings are recorded server-side, so they can't be inflated. |
| **Entitlements** | Published funnels: Starter 1 / Growth 5 / Agency unlimited. A/B testing on Growth+. Both enforced by DB triggers. The "Powered by" badge follows the storefront rule. |

**Not built yet:** image upload inside the editor (it takes a storage path today), drag-and-drop reordering (arrow buttons today), the AI "rewrite this funnel for my niche" action, and the Stripe deposit on `checkout` steps. Until Phase 3, the package-offer button opens the scheduler with the package pre-selected.

---

## 3. Routing map

`proxy.ts` (Next 16's name for middleware) routes by **host**:

| Host | Path | Purpose |
|---|---|---|
| `thevirtualcircle.com` | `/`, `/pricing`, `/blog/*` | Marketing |
| | `/[slug]` | **Public VA storefront** (ISR, revalidates every 5 min plus on edit) |
| | `/[slug]/opengraph-image` | Per-VA OG card (headshot, name, headline, value prop) |
| | `/[slug]/f/[funnel]/[[...step]]` | **Built-in funnel** (entry step indexable, deeper steps `noindex`) |
| | `/dashboard/*`, `/login` … | → 308 redirect to `app.` |
| `app.thevirtualcircle.com` | `/` → `/dashboard` | |
| | `/login`, `/signup`, `/auth/callback` | Supabase Auth (magic link + Google OAuth) |
| | `/onboarding` | AI onboarding wizard (7 questions → profile, packages, templates) |
| | `/dashboard` | Overview (credits, pipeline, views, contracts) |
| | `/dashboard/storefront/{content,theme,domain,booking}` | Profile builder |
| | `/dashboard/funnels` | Funnel list + template gallery |
| | `/dashboard/funnels/[id]` | Funnel designer: flow canvas, qualification branches, A/B results, step conversion |
| | `/dashboard/funnels/[id]/steps/[stepId]` | Page editor: block list + live branded preview, per variant |
| | `/dashboard/leads`, `/dashboard/leads/search`, `/dashboard/leads/[id]` | CRM kanban + ICP search/reveal |
| | `/dashboard/outreach/{campaigns,[id],inbox,mailboxes}` | Sequences + unified inbox |
| | `/dashboard/contracts/{new,[id]}`, `/dashboard/clients/[id]` | Contracts + engagements |
| | `/dashboard/billing`, `/dashboard/settings/{team,payouts}` | Stripe portal, Connect onboarding, team |
| `janedoe.com` (verified custom domain) | `/` → rewrite `/jane-doe` | White-label storefront |
| | `/sign/[token]` | Contract review + e-sign + deposit (white-label) |
| | `/portal/*` | Client portal (white-label on Agency) |
| | `/f/[funnel]/[step]` | Funnels on the VA's own domain |
| any storefront host | `/booking/[token]` | Invitee reschedule/cancel |
| | `/api/public/views` | View beacon |
| | `/api/public/funnel-events` | Funnel step-view beacon (only *views* are client-reported) |
| API (not matched by proxy) | `/api/webhooks/stripe` | Platform Billing events |
| | `/api/webhooks/stripe-connect` | Connected-account events (invoices, deposits, `account.updated`) |
| | `/api/webhooks/email/{google,microsoft}` | Reply/bounce ingestion (Gmail push / Graph subscriptions) |
| | `/api/t/o/[messageId]`, `/api/t/c/[messageId]` | Open pixel and click redirect (click lands on storefront with `?t=`) |
| | `/api/cron/{sequence-runner,verify-domains,rollup-stats}` | Vercel Cron, guarded by `CRON_SECRET` |

**Custom-domain flow:**
1. The VA enters `janedoe.com`. We call the Vercel Domains API to add it and show a CNAME (`cname.thevirtualcircle.com`) plus a TXT record `_tvc-verify` = `verification_token`.
2. The `verify-domains` cron confirms DNS and sets `status='verified'`.
3. `resolve_custom_domain()` returns the slug only while the plan still includes custom domains. A downgrade switches the domain off with no extra code.
4. The proxy caches lookups per instance (5 min for hits, 30 s for misses).

Canonical URLs point at the custom domain, so the root `/slug` copy doesn't compete in SEO.

**Reserved slugs:** a DB trigger plus the `reserved_slugs` table stop VAs from claiming `dashboard`, `api`, `sign` and similar.

---

## 4. Phased MVP roadmap

### Phase 1: Storefront + Auth + Billing/Credit gating (weeks 1–5)
1. Supabase project, migration, Storage buckets (`public/` for headshots and images, `private/` for signatures and PDFs), pg_cron jobs.
2. Auth: magic link + Google. Workspace is created on first login. *Built: `app/login`, `app/auth/callback`, `app/logout`, `bootstrap_workspace()` in 0003.*
3. **Onboarding wizard.** Seven questions: niche, top skills, tools, rate model and price, target industries, years of experience, timezone. One structured-output LLM call (JSON schema) returns the headline, value prop, bio, 3 packages, FAQ and 2 outreach templates. The VA edits the result before publishing. *Built: `app/onboarding`, `lib/onboarding/*`, `lib/ai/router.ts`, `complete_onboarding()` in 0003. With no `AI_API_KEY` it falls back to template copy, so sign-up never blocks on the LLM.* (FAQ generation is still to do.)
4. Storefront builder (sections, packages, tools, testimonials, portfolio, theme, slug) and the public `/[slug]` page with OG image, badge gating and the booking widget. *Built: the editor at `app/dashboard/storefront` covers profile, headshot upload, slug, brand, packages, tools, booking settings, weekly hours, SEO and publish. Saves go through one transactional RPC, `save_storefront()` in 0004. Testimonials and portfolio editors are still to do.*
5. Scheduler: availability rules, slots RPC, booking RPC, confirmation emails with `.ics` (Resend), reschedule/cancel link. Google Calendar busy-time sync comes in Phase 1b.
6. Stripe Billing: Checkout for the 3 tiers × 2 intervals, Customer Portal, webhook, drip cron, top-up checkout. *Built: `app/dashboard/billing` and `scripts/setup-stripe.mjs`, which creates products, prices, lookup keys and the portal config, and mirrors them into `stripe_prices`. The drip cron is still to do.*
7. Custom domains (Growth+). Dashboard overview (*scaffolded*).
8. **Funnel builder v1** (*scaffolded*): 4 templates, block editor with live preview, flow designer, qualification routing, booking inside funnels, unique-visitor analytics.
9. **Exit criteria:** a VA can sign up, pay, publish, share a link that unfurls with an OG card, and receive bookings.

### Phase 2: Lead CRM + metering + AI outreach (weeks 6–11)
1. ICP builder with search over the cached pool. Results are masked (name, title, company) until revealed.
2. **AI ICP check** before a bulk unlock. A cheap model scores 0–100 against the VA's niche, and low-fit leads are flagged *before* credits are spent.
3. **Reveal pipeline:** fresh cache hit (< 90 days) → no vendor call. Otherwise call providers in order and stop at the first *verified* email (then verify through an SMTP-check provider). Then, in one transaction: `consume_lead_credits` + `lead_reveals` + `leads`. If the result isn't verified, refund automatically with a `refund` ledger row.
4. Kanban CRM over `lead_stage`, with notes, activities and CSV import (imports cost no credits).
5. Mailbox OAuth (Gmail/Graph): tokens go in Vault, with a daily cap and a warm-up ramp.
6. Sequence builder: steps, delays, send window, and stop-on-reply.
7. Sequence runner (cron every 5 min): picks due enrollments `FOR UPDATE SKIP LOCKED`, checks `suppressions` and `meter_usage('email')`, generates the icebreaker once per enrollment, and sends through the VA's mailbox.
8. **AI icebreakers:** input = company `website_summary` + hiring signals + the VA's storefront. Output = 1–2 sentences. Every email links to the storefront with `?t=<tracking_token>`.
9. Unified inbox: reply ingestion, threading on `thread_key`, open/click/storefront-visit events. A reply sets the lead to `replied` and stops the sequence.
10. LinkedIn steps become **manual tasks** (pre-written message + deep link). See Risks.
11. **Funnels v2:** A/B testing (*scaffolded*), lead magnets → nurture enrolment (*scaffolded*), outreach campaigns that land on a funnel, the AI funnel-copy rewrite, image upload and drag-and-drop in the editor.

### Phase 3: Contracts + native e-sign + Connect + client portal (weeks 12–17)
1. Platform templates (SOW + Independent Contractor Agreement). Agency tier adds custom templates.
2. **One-click generation:** lead + package → LLM fills the variables and drafts the scope → stored as an immutable `contract_versions` row with `content_sha256`.
3. **Signing flow** at `/sign/[token]`. The token is hashed in the DB, expires, and is single-use per signer:
   1. Show the ESIGN consumer disclosure and record consent.
   2. Render the exact version and check its hash.
   3. Capture the legal name and a drawn or typed signature, then an explicit intent checkbox and click.
   4. Store a `signatures` row with the doc hash, HMAC'd IP, user agent and timestamp. Every step appends a hash-chained `contract_audit_events` row.
4. When all parties have signed: render the PDF with an audit-certificate page (Playwright/`pdf-lib`), store its SHA-256, and email both parties a copy.
5. **Deposit in the same flow** (also powers funnel `checkout` steps): Stripe Checkout on the VA's connected account (direct charge) with `application_fee_amount = amount × tier bps` (150/50/0). The webhook sets `deposit_paid_at` and creates the `client` and `engagement`.
6. Connect Express onboarding, recurring retainer invoices, hourly invoices from `time_entries`.
7. **Client portal** (Growth+; white-label on Agency): magic-link login, retainer hours used vs. included, deliverables, invoices, shared links.

---

## 5. Risks to resolve before launch

1. **Data-vendor terms.** Most enrichment providers (Apollo, ZoomInfo, Hunter and others) **forbid reselling data or pooling it across customers** under standard plans. The cross-tenant cache is the main margin lever. It needs a reseller/OEM agreement, or a provider whose terms allow redistribution. Otherwise each reveal must be a fresh, licensed lookup.
2. **LinkedIn automation** (auto-connect/auto-message) breaks LinkedIn's User Agreement and gets accounts restricted. The design ships it as assisted manual tasks. Only partner-approved APIs should ever automate it.
3. **Cold-email law.** CAN-SPAM requires an unsubscribe link and a physical address in every email. The UK and EU (PECR/GDPR) need a legitimate-interest basis, and some contacts need opt-in. Canada (CASL) generally needs consent. Default rules: geo-aware sending, a platform-wide suppression list, one-click unsubscribe (RFC 8058) and bounce/complaint auto-pause.
4. **E-signatures.** Native capture meets ESIGN/UETA (consent, intent, attribution, retention) and eIDAS *simple* electronic signatures. It is **not** an eIDAS Advanced or Qualified signature. Excluded document types (wills, some real-estate instruments) must be blocked. Have counsel review the consent text and the templates. The platform's templates should be framed as templates, not legal advice.
5. **Stripe Connect.** "0% platform fee" still leaves Stripe's processing fees on the VA. Use Express accounts and direct charges so the VA is merchant of record.
6. **Deliverability.** Send only from the VA's own mailbox, with per-mailbox caps (start at 30–40/day) and SPF/DKIM/DMARC checks in onboarding. Don't make the 10k/mo Agency quota achievable from a single inbox.
