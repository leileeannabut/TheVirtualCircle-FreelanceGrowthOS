-- =============================================================================
-- The Virtual Circle — core schema (PostgreSQL 15+ / Supabase)
--
-- Multi-tenancy model
--   * TENANT = workspace. Every tenant-owned row carries `workspace_id`.
--   * Users join workspaces through `workspace_members` (Agency tier = many
--     members + up to 5 storefronts in one workspace).
--   * Row-Level Security on every tenant table: `is_workspace_member(workspace_id)`.
--   * Money / credit / audit tables are READ-ONLY to tenants. All writes go
--     through SECURITY DEFINER functions (or the service role in webhooks/cron).
--   * The shared lead pool (`lead_companies`, `lead_contacts`) has RLS enabled
--     with NO policies: only the service role can read it, and tenants only
--     ever see a contact's email/phone after a credit-charged reveal copies it
--     into their own `leads` row.
--   * Anonymous visitors never query tables directly; public storefront data is
--     served by whitelisting SECURITY DEFINER functions (get_public_storefront,
--     resolve_custom_domain, get_available_slots, book_discovery_call).
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists btree_gist;

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
create type plan_tier            as enum ('starter', 'growth', 'agency');
create type billing_interval     as enum ('month', 'year');
create type subscription_status  as enum ('trialing','active','past_due','canceled','unpaid','incomplete','incomplete_expired','paused');
create type member_role          as enum ('owner', 'admin', 'member');

create type credit_bucket        as enum ('monthly', 'rollover');
create type credit_entry_type    as enum ('drip_grant', 'topup_purchase', 'consume', 'refund', 'period_expire', 'admin_adjust');

create type domain_status        as enum ('pending', 'verified', 'failed');
create type section_kind         as enum ('hero', 'video', 'tools', 'packages', 'portfolio', 'testimonials', 'booking', 'faq');
create type package_billing      as enum ('hourly', 'monthly_retainer', 'one_time');
create type booking_status       as enum ('confirmed', 'canceled', 'completed', 'no_show');

create type lead_stage           as enum ('new','contacted','replied','discovery_call','proposal_sent','closed_won','closed_lost');
create type lead_source          as enum ('engine', 'import', 'inbound_booking', 'manual');
create type email_verification   as enum ('verified', 'risky', 'invalid', 'unknown');
create type suppression_reason   as enum ('unsubscribe', 'hard_bounce', 'complaint', 'manual');

create type mailbox_provider     as enum ('google', 'microsoft', 'smtp');
create type campaign_status      as enum ('draft', 'active', 'paused', 'completed', 'archived');
create type step_channel         as enum ('email', 'linkedin_connect', 'linkedin_message', 'manual_task');
create type enrollment_status    as enum ('active', 'paused', 'replied', 'completed', 'bounced', 'unsubscribed');
create type message_direction    as enum ('outbound', 'inbound');
create type message_status       as enum ('draft', 'queued', 'sent', 'delivered', 'bounced', 'failed', 'received');
create type message_event_kind   as enum ('open', 'click', 'storefront_visit', 'reply', 'bounce', 'complaint', 'unsubscribe');

create type ai_generation_kind   as enum ('onboarding_profile', 'profile_copy', 'service_package', 'outreach_template', 'icebreaker', 'icp_check', 'sow', 'contract');

create type template_kind        as enum ('sow', 'contractor_agreement', 'nda', 'custom');
create type contract_status      as enum ('draft', 'sent', 'viewed', 'partially_signed', 'signed', 'declined', 'voided', 'expired');
create type signer_role          as enum ('provider', 'client');
create type signer_status        as enum ('pending', 'viewed', 'signed', 'declined');
create type signature_method     as enum ('drawn', 'typed');
create type contract_event       as enum ('created','version_created','sent','email_delivered','viewed','consent_given','signed','declined','voided','completed','pdf_generated','downloaded','deposit_paid');

create type engagement_status    as enum ('active', 'paused', 'ended');
create type deliverable_status   as enum ('todo', 'in_progress', 'in_review', 'done');
create type invoice_status       as enum ('draft', 'open', 'paid', 'void', 'uncollectible');
create type invoice_kind         as enum ('deposit', 'retainer', 'hourly', 'one_off');

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function forbid_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;

-- =============================================================================
-- 1. IDENTITY & TENANCY
-- =============================================================================
create table profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text,
  avatar_url    text,
  created_at    timestamptz not null default now()
);

create table workspaces (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  owner_id             uuid not null references profiles(id),
  -- Denormalised entitlement cache, written ONLY by the Stripe webhook.
  plan_tier            plan_tier not null default 'starter',
  subscription_status  subscription_status not null default 'incomplete',
  stripe_customer_id   text unique,
  onboarding_completed_at timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger trg_workspaces_updated before update on workspaces for each row execute function set_updated_at();

create table workspace_members (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  role         member_role not null default 'member',
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on workspace_members (user_id);

-- RLS predicate. SECURITY DEFINER so it can read workspace_members without recursion.
create or replace function is_workspace_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;

create or replace function is_workspace_admin(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspace_members m
                 where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;

-- =============================================================================
-- 2. PLANS, SUBSCRIPTIONS, USAGE & CREDIT LEDGER
-- =============================================================================
create table plans (
  tier                         plan_tier primary key,
  name                         text not null,
  monthly_price_cents          int  not null,
  annual_price_cents_per_month int  not null,         -- 20% discount, billed yearly
  lead_credits_monthly         int  not null,
  lead_channels                text[] not null,       -- {'email'} | {'email','linkedin'} | {'email','linkedin','phone','hiring_signals'}
  emails_monthly               int  not null,
  active_campaigns_limit       int,                   -- null = unlimited
  ai_generations_monthly       int,                   -- null = unlimited (fair-use soft cap enforced in app)
  active_contracts_limit       int,                   -- null = unlimited
  storefronts_limit            int  not null,
  custom_domain                boolean not null,
  remove_powered_by            boolean not null,
  client_portal                boolean not null,
  white_label_portal           boolean not null,
  custom_sow_templates         boolean not null,
  connect_fee_bps              int  not null          -- 150 = 1.5%
);

insert into plans values
 ('starter','Starter', 3900, 3100,  150, '{email}',                                 500, 1,    50,   3,    1, false, false, false, false, false, 150),
 ('growth', 'Growth',  7900, 6300,  600, '{email,linkedin}',                       2500, null, null, null, 1, true,  true,  true,  false, false,  50),
 ('agency', 'Agency', 14900,11900, 2000, '{email,linkedin,phone,hiring_signals}', 10000, null, null, null, 5, true,  true,  true,  true,  true,    0);

create table stripe_prices (
  stripe_price_id text primary key,
  tier            plan_tier,                 -- null for one-time products
  interval        billing_interval,
  product_kind    text not null check (product_kind in ('subscription','credit_topup')),
  credits         int,                       -- for credit_topup (250)
  active          boolean not null default true
);

create table subscriptions (
  id                    text primary key,                  -- Stripe subscription id
  workspace_id          uuid not null references workspaces(id) on delete cascade,
  stripe_price_id       text references stripe_prices(stripe_price_id),
  tier                  plan_tier not null,
  interval              billing_interval not null,
  status                subscription_status not null,
  current_period_start  timestamptz not null,
  current_period_end    timestamptz not null,
  cancel_at_period_end  boolean not null default false,
  trial_end             timestamptz,
  updated_at            timestamptz not null default now()
);
create index on subscriptions (workspace_id);

-- Every webhook event is recorded once → idempotent processing.
create table stripe_events (
  id            text primary key,           -- evt_...
  type          text not null,
  account       text,                       -- set for Connect events
  payload       jsonb not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  error         text
);

-- One row per MONTHLY usage window (annual plans get 12 windows/yr via cron).
create table usage_periods (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references workspaces(id) on delete cascade,
  tier                 plan_tier not null,
  period_start         timestamptz not null,
  period_end           timestamptz not null,
  lead_quota           int not null,
  email_quota          int not null,
  ai_quota             int,                 -- null = unlimited
  leads_used           int not null default 0,
  ai_generations_used  int not null default 0,
  emails_sent          int not null default 0,
  created_at           timestamptz not null default now(),
  unique (workspace_id, period_start),
  check (period_end > period_start),
  exclude using gist (workspace_id with =, tstzrange(period_start, period_end) with &&)   -- never two live windows
);
create index on usage_periods (workspace_id, period_end desc);

-- Weekly drip tranches: 150/mo → 38+38+37+37 across the period, etc.
create table credit_drips (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  usage_period_id  uuid not null references usage_periods(id) on delete cascade,
  tranche          smallint not null,
  release_at       timestamptz not null,
  amount           int not null check (amount > 0),
  released_at      timestamptz,
  unique (usage_period_id, tranche)
);
create index credit_drips_due on credit_drips (release_at) where released_at is null;

-- Append-only double-entry-style ledger. Balance = SUM(amount) per bucket.
create table credit_ledger (
  id               bigint generated always as identity primary key,
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  bucket           credit_bucket not null,
  entry_type       credit_entry_type not null,
  amount           int not null check (amount <> 0),       -- +grant / −consume
  usage_period_id  uuid references usage_periods(id),
  reference_type   text,                                   -- 'lead_reveal' | 'credit_drip' | 'topup' | ...
  reference_id     text,
  idempotency_key  text unique,
  created_at       timestamptz not null default now()
);
create index on credit_ledger (workspace_id, created_at desc);
create trigger trg_credit_ledger_immutable before update or delete on credit_ledger
  for each row execute function forbid_mutation();

-- Materialised running balance (row-locked on every mutation → no overdraft races).
create table credit_balances (
  workspace_id      uuid primary key references workspaces(id) on delete cascade,
  monthly_balance   int not null default 0 check (monthly_balance  >= 0),
  rollover_balance  int not null default 0 check (rollover_balance >= 0),
  updated_at        timestamptz not null default now()
);

create table credit_topups (
  id                          uuid primary key default gen_random_uuid(),
  workspace_id                uuid not null references workspaces(id) on delete cascade,
  stripe_checkout_session_id  text not null unique,
  credits                     int not null,
  amount_cents                int not null,
  created_at                  timestamptz not null default now()
);

-- =============================================================================
-- 3. STOREFRONTS (public VA profiles)
-- =============================================================================
create table storefronts (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references workspaces(id) on delete cascade,
  owner_user_id         uuid references profiles(id),          -- the VA this storefront represents
  slug                  citext not null unique
                        check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  display_name          text not null,
  headline              text not null,                         -- "Executive VA for Real-Estate Founders"
  value_proposition     text,
  bio                   text,
  location              text,
  headshot_path         text,                                  -- storage: public/headshots/...
  video_url             text,                                  -- validated YouTube/Vimeo/Loom only
  accent_color          text not null default '#0D1B2A' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  font_preset           text not null default 'modern' check (font_preset in ('modern','classic','editorial','friendly')),
  timezone              text not null default 'America/New_York',
  booking_enabled       boolean not null default true,
  booking_duration_min  int not null default 30 check (booking_duration_min between 15 and 120),
  booking_buffer_min    int not null default 15,
  booking_notice_hours  int not null default 12,
  booking_horizon_days  int not null default 21,
  seo_title             text,
  seo_description       text,
  is_published          boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index on storefronts (workspace_id);
create trigger trg_storefronts_updated before update on storefronts for each row execute function set_updated_at();

-- Slugs that collide with platform routes.
create table reserved_slugs (slug citext primary key);
insert into reserved_slugs (slug) values
 ('app'),('api'),('dashboard'),('login'),('signup'),('logout'),('auth'),('onboarding'),('pricing'),('about'),
 ('blog'),('help'),('support'),('legal'),('terms'),('privacy'),('admin'),('settings'),('billing'),('portal'),
 ('sign'),('s'),('c'),('t'),('book'),('invoice'),('static'),('assets'),('www'),('mail'),('status');

create or replace function check_reserved_slug() returns trigger language plpgsql as $$
begin
  if exists (select 1 from reserved_slugs r where r.slug = new.slug) then
    raise exception 'slug "%" is reserved', new.slug using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_storefronts_slug before insert or update of slug on storefronts
  for each row execute function check_reserved_slug();

-- Enforce the per-tier storefront limit (Agency = 5).
create or replace function enforce_storefront_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select p.storefronts_limit into lim from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id;
  select count(*) into cnt from storefronts where workspace_id = new.workspace_id;
  if cnt >= lim then raise exception 'storefront limit (%) reached for plan', lim using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger trg_storefront_limit before insert on storefronts for each row execute function enforce_storefront_limit();

create table custom_domains (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references workspaces(id) on delete cascade,
  storefront_id       uuid not null unique references storefronts(id) on delete cascade,
  hostname            citext not null unique check (hostname ~ '^([a-z0-9-]+\.)+[a-z]{2,}$'),
  verification_token  text not null default encode(gen_random_bytes(16), 'hex'),  -- TXT _tvc-verify.<host>
  status              domain_status not null default 'pending',
  last_checked_at     timestamptz,
  verified_at         timestamptz,
  created_at          timestamptz not null default now()
);

create table storefront_sections (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  storefront_id uuid not null references storefronts(id) on delete cascade,
  kind          section_kind not null,
  position      smallint not null,
  is_visible    boolean not null default true,
  heading       text,
  settings      jsonb not null default '{}',
  unique (storefront_id, kind)
);

create table service_packages (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  storefront_id   uuid not null references storefronts(id) on delete cascade,
  name            text not null,                     -- "20 hrs/month Executive Support"
  description     text,
  billing         package_billing not null,
  hours_per_month numeric(6,2),
  price_cents     int not null check (price_cents >= 0),
  currency        char(3) not null default 'USD',
  features        text[] not null default '{}',
  deposit_percent smallint not null default 50 check (deposit_percent between 0 and 100),
  is_featured     boolean not null default false,
  is_active       boolean not null default true,
  position        smallint not null default 0
);
create index on service_packages (storefront_id, position);

create table tools (
  id        uuid primary key default gen_random_uuid(),
  slug      citext not null unique,          -- 'notion', 'hubspot', 'quickbooks'
  name      text not null,
  category  text not null,                   -- 'Project Mgmt', 'CRM', 'Finance', ...
  icon_path text
);

create table storefront_tools (
  storefront_id uuid not null references storefronts(id) on delete cascade,
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  tool_id       uuid not null references tools(id),
  proficiency   smallint check (proficiency between 1 and 5),
  position      smallint not null default 0,
  primary key (storefront_id, tool_id)
);

create table portfolio_items (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references workspaces(id) on delete cascade,
  storefront_id  uuid not null references storefronts(id) on delete cascade,
  title          text not null,
  client_label   text,                       -- "Series-A SaaS founder" (anonymised OK)
  summary        text not null,
  outcome_metric text,                       -- "Saved 12 hrs/week"
  image_path     text,
  url            text,
  position       smallint not null default 0
);

create table testimonials (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  storefront_id uuid not null references storefronts(id) on delete cascade,
  author_name   text not null,
  author_title  text,
  company       text,
  quote         text not null,
  avatar_path   text,
  rating        smallint check (rating between 1 and 5),
  is_published  boolean not null default true,
  position      smallint not null default 0
);

-- Raw view beacons (append-only; roll up nightly into storefront_daily_stats).
create table storefront_views (
  id              bigint generated always as identity primary key,
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  storefront_id   uuid not null references storefronts(id) on delete cascade,
  viewed_at       timestamptz not null default now(),
  path            text,
  referrer_host   text,
  utm_source      text,
  utm_campaign    text,
  visitor_hash    text,                      -- sha256(ip + UA + daily salt) → no raw PII
  lead_id         uuid                       -- set when the visit came from an outreach link (?t=token)
);
create index on storefront_views (storefront_id, viewed_at desc);

create table storefront_daily_stats (
  storefront_id   uuid not null references storefronts(id) on delete cascade,
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  day             date not null,
  views           int not null default 0,
  unique_visitors int not null default 0,
  outreach_visits int not null default 0,
  bookings        int not null default 0,
  primary key (storefront_id, day)
);

-- =============================================================================
-- 4. BOOKINGS (built-in discovery-call scheduler)
-- =============================================================================
create table availability_rules (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  storefront_id uuid not null references storefronts(id) on delete cascade,
  weekday       smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  start_time    time not null,
  end_time      time not null,
  check (end_time > start_time)
);

create table availability_overrides (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  storefront_id uuid not null references storefronts(id) on delete cascade,
  day           date not null,
  is_unavailable boolean not null default true,
  start_time    time,
  end_time      time
);

-- =============================================================================
-- 5. LEADS — shared enrichment pool (service-role only) + tenant CRM
-- =============================================================================
create table lead_companies (
  id               uuid primary key default gen_random_uuid(),
  domain           citext unique,
  name             text not null,
  industry         text,
  employee_range   int4range,
  country          char(2),
  region           text,
  city             text,
  description      text,
  website_summary  text,                     -- LLM summary cached for icebreakers
  linkedin_url     text,
  hiring_signals   jsonb not null default '[]',   -- [{role:'Executive Assistant', posted_at:'…', source:'…'}]
  last_enriched_at timestamptz,
  created_at       timestamptz not null default now()
);
create index on lead_companies (industry, country);

create table lead_contacts (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid references lead_companies(id) on delete set null,
  full_name          text not null,
  title              text,
  seniority          text,
  linkedin_url       text unique,
  email              citext unique,
  email_status       email_verification not null default 'unknown',
  email_verified_at  timestamptz,
  phone              text,
  source_provider    text,                    -- 'apollo' | 'prospeo' | 'hunter' | ...
  provider_cost_micros int not null default 0, -- what WE paid; margin tracking
  last_enriched_at   timestamptz,
  created_at         timestamptz not null default now()
);
create index on lead_contacts (company_id);

create table icp_profiles (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  name          text not null,
  filters       jsonb not null,    -- {industries:[], employee_min, employee_max, countries:[], titles:[], hiring_signals:bool}
  created_at    timestamptz not null default now()
);

create table leads (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  storefront_id    uuid references storefronts(id) on delete set null,
  contact_id       uuid references lead_contacts(id) on delete set null,
  company_id       uuid references lead_companies(id) on delete set null,
  owner_user_id    uuid references profiles(id),
  first_name       text,
  last_name        text,
  title            text,
  company_name     text,
  company_domain   citext,
  email            citext,                  -- populated only after reveal / inbound / import
  email_status     email_verification not null default 'unknown',
  phone            text,
  linkedin_url     text,
  stage            lead_stage not null default 'new',
  source           lead_source not null,
  icp_score        smallint check (icp_score between 0 and 100),
  icp_rationale    text,
  est_value_cents  int,
  tracking_token   text not null unique default encode(gen_random_bytes(9), 'hex'),   -- ?t= on storefront links
  last_activity_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, contact_id)
);
create index on leads (workspace_id, stage);
create index on leads (workspace_id, email);
create trigger trg_leads_updated before update on leads for each row execute function set_updated_at();

create table lead_reveals (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  lead_id          uuid not null references leads(id) on delete cascade,
  contact_id       uuid not null references lead_contacts(id),
  fields           text[] not null,            -- {'email'} | {'email','phone'}
  credits_charged  int not null,
  served_from_cache boolean not null,          -- true = zero vendor cost (pure margin)
  ledger_entry_id  bigint references credit_ledger(id),
  created_at       timestamptz not null default now(),
  unique (workspace_id, contact_id)            -- never charge twice for the same contact
);

create table lead_stage_history (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id      uuid not null references leads(id) on delete cascade,
  from_stage   lead_stage,
  to_stage     lead_stage not null,
  changed_by   uuid references profiles(id),
  changed_at   timestamptz not null default now()
);

create or replace function log_lead_stage() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into lead_stage_history (workspace_id, lead_id, from_stage, to_stage, changed_by)
    values (new.workspace_id, new.id, case when tg_op = 'UPDATE' then old.stage end, new.stage, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_leads_stage after insert or update of stage on leads for each row execute function log_lead_stage();

create table lead_activities (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  lead_id      uuid not null references leads(id) on delete cascade,
  actor_id     uuid references profiles(id),
  kind         text not null,                 -- 'note' | 'call' | 'email' | 'linkedin_task' | 'booking'
  body         text,
  metadata     jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index on lead_activities (lead_id, created_at desc);

-- workspace_id NULL = platform-wide suppression (hard bounces, complaints).
create table suppressions (
  id           bigint generated always as identity primary key,
  workspace_id uuid references workspaces(id) on delete cascade,
  email        citext not null,
  reason       suppression_reason not null,
  created_at   timestamptz not null default now(),
  unique nulls not distinct (workspace_id, email)
);

-- Bookings come after leads (FK).
create table bookings (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  storefront_id    uuid not null references storefronts(id) on delete cascade,
  lead_id          uuid references leads(id) on delete set null,
  invitee_name     text not null,
  invitee_email    citext not null,
  invitee_company  text,
  notes            text,
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  status           booking_status not null default 'confirmed',
  meeting_url      text,
  manage_token_hash text not null,         -- sha256 of the reschedule/cancel link token
  created_at       timestamptz not null default now(),
  check (ends_at > starts_at),
  -- Hard guarantee against double-booking, even under concurrent requests.
  exclude using gist (storefront_id with =, tstzrange(starts_at, ends_at) with &&) where (status = 'confirmed')
);

-- =============================================================================
-- 6. OUTREACH (sequences, mailboxes, unified inbox)
-- =============================================================================
create table mailboxes (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  provider         mailbox_provider not null,
  email_address    citext not null,
  display_name     text,
  credentials_secret_id uuid,             -- Supabase Vault secret id (OAuth refresh token); never plaintext
  daily_send_limit int not null default 40,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (workspace_id, email_address)
);

create table campaigns (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  storefront_id   uuid references storefronts(id) on delete set null,   -- link target in emails
  mailbox_id      uuid references mailboxes(id) on delete set null,
  name            text not null,
  status          campaign_status not null default 'draft',
  timezone        text not null default 'America/New_York',
  send_days       smallint[] not null default '{1,2,3,4,5}',
  send_window     int4range not null default '[540,1020)',              -- minutes after midnight (9:00–17:00)
  daily_cap       int not null default 40,
  stop_on_reply   boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on campaigns (workspace_id, status);
create trigger trg_campaigns_updated before update on campaigns for each row execute function set_updated_at();

-- Tier gate: Starter may have only 1 active campaign.
create or replace function enforce_campaign_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return new; end if;
  select p.active_campaigns_limit into lim from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id;
  if lim is null then return new; end if;
  select count(*) into cnt from campaigns where workspace_id = new.workspace_id and status = 'active' and id <> new.id;
  if cnt >= lim then raise exception 'active campaign limit (%) reached — upgrade to Growth', lim using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger trg_campaign_limit before insert or update of status on campaigns for each row execute function enforce_campaign_limit();

create table campaign_steps (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  campaign_id      uuid not null references campaigns(id) on delete cascade,
  position         smallint not null,
  channel          step_channel not null default 'email',
  delay_days       smallint not null default 0,     -- after previous step
  subject_template text,
  body_template    text not null,                   -- {{first_name}} {{icebreaker}} {{storefront_url}}
  ai_personalize   boolean not null default true,
  unique (campaign_id, position)
);

create table campaign_enrollments (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  campaign_id   uuid not null references campaigns(id) on delete cascade,
  lead_id       uuid not null references leads(id) on delete cascade,
  status        enrollment_status not null default 'active',
  current_step  smallint not null default 0,
  next_run_at   timestamptz,
  icebreaker    text,                                 -- AI-generated once per enrollment, reused across steps
  enrolled_at   timestamptz not null default now(),
  unique (campaign_id, lead_id)
);
create index enrollments_due on campaign_enrollments (next_run_at) where status = 'active';

create table ai_generations (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  user_id          uuid references profiles(id),
  kind             ai_generation_kind not null,
  model            text not null,
  input_tokens     int not null default 0,
  output_tokens    int not null default 0,
  cost_micros      int not null default 0,          -- our cost in micro-USD
  counts_toward_quota boolean not null,             -- icebreakers are metered as emails, not generations
  output           jsonb,
  created_at       timestamptz not null default now()
);
create index on ai_generations (workspace_id, created_at desc);

create table messages (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references workspaces(id) on delete cascade,
  lead_id             uuid references leads(id) on delete set null,
  enrollment_id       uuid references campaign_enrollments(id) on delete set null,
  step_id             uuid references campaign_steps(id) on delete set null,
  mailbox_id          uuid references mailboxes(id) on delete set null,
  direction           message_direction not null,
  channel             step_channel not null default 'email',
  from_address        citext,
  to_address          citext,
  subject             text,
  body_html           text,
  body_text           text,
  provider_message_id text,
  thread_key          text,                          -- RFC 5322 References / provider thread id
  status              message_status not null,
  ai_generation_id    uuid references ai_generations(id),
  scheduled_at        timestamptz,
  sent_at             timestamptz,
  created_at          timestamptz not null default now()
);
create index on messages (workspace_id, thread_key);
create index on messages (workspace_id, created_at desc);
create unique index on messages (mailbox_id, provider_message_id) where provider_message_id is not null;

create table message_events (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  message_id   uuid not null references messages(id) on delete cascade,
  kind         message_event_kind not null,
  url          text,
  occurred_at  timestamptz not null default now(),
  metadata     jsonb not null default '{}'
);
create index on message_events (message_id, kind);

-- =============================================================================
-- 7. CLIENTS, CONTRACTS & NATIVE E-SIGNATURE
-- =============================================================================
create table clients (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references workspaces(id) on delete cascade,
  storefront_id         uuid references storefronts(id) on delete set null,
  lead_id               uuid references leads(id) on delete set null,
  company_name          text,
  primary_contact_name  text not null,
  primary_email         citext not null,
  connect_customer_id   text,               -- cus_ on the VA's connected account
  portal_enabled        boolean not null default false,
  created_at            timestamptz not null default now(),
  unique (workspace_id, primary_email)
);

-- Client portal identities (Supabase Auth magic link, separate from VA members).
create table client_users (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  client_id     uuid not null references clients(id) on delete cascade,
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  email         citext not null,
  name          text,
  last_login_at timestamptz,
  unique (client_id, email)
);

create or replace function is_client_user(cl uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from client_users cu where cu.client_id = cl and cu.auth_user_id = auth.uid());
$$;

create table document_templates (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid references workspaces(id) on delete cascade,   -- null = platform template
  kind          template_kind not null,
  name          text not null,
  body_markdown text not null,                                      -- Handlebars-style {{variables}}
  variables     jsonb not null default '[]',
  version       int not null default 1,
  is_default    boolean not null default false,
  created_at    timestamptz not null default now()
);

create table contracts (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references workspaces(id) on delete cascade,
  storefront_id         uuid references storefronts(id) on delete set null,
  lead_id               uuid references leads(id) on delete set null,
  client_id             uuid references clients(id) on delete set null,
  service_package_id    uuid references service_packages(id) on delete set null,
  template_id           uuid references document_templates(id),
  title                 text not null,
  status                contract_status not null default 'draft',
  current_version_id    uuid,                                     -- FK added below
  deposit_amount_cents  int not null default 0,
  currency              char(3) not null default 'USD',
  deposit_paid_at       timestamptz,
  expires_at            timestamptz,
  sent_at               timestamptz,
  completed_at          timestamptz,
  signed_pdf_path       text,                                     -- private bucket
  signed_pdf_sha256     text,
  archived_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index on contracts (workspace_id, status);
create trigger trg_contracts_updated before update on contracts for each row execute function set_updated_at();

-- Tier gate: Starter may have 3 active contracts.
create or replace function enforce_contract_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select p.active_contracts_limit into lim from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id;
  if lim is null then return new; end if;
  select count(*) into cnt from contracts
   where workspace_id = new.workspace_id and archived_at is null
     and status in ('draft','sent','viewed','partially_signed','signed') and id <> new.id;
  if cnt >= lim then raise exception 'active contract limit (%) reached — upgrade to Growth', lim using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger trg_contract_limit before insert on contracts for each row execute function enforce_contract_limit();

-- Immutable document snapshots. Signers always sign a specific version hash.
create table contract_versions (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  contract_id     uuid not null references contracts(id) on delete cascade,
  version         int not null,
  body_markdown   text not null,
  rendered_html   text not null,
  content_sha256  text not null,
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  unique (contract_id, version)
);
create trigger trg_contract_versions_immutable before update on contract_versions
  for each row execute function forbid_mutation();
alter table contracts add constraint contracts_current_version_fk
  foreign key (current_version_id) references contract_versions(id) deferrable initially deferred;

create table contract_signers (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references workspaces(id) on delete cascade,
  contract_id        uuid not null references contracts(id) on delete cascade,
  role               signer_role not null,
  name               text not null,
  email              citext not null,
  signing_order      smallint not null default 1,
  access_token_hash  text unique,            -- sha256(magic-link token); raw token only ever in the email
  token_expires_at   timestamptz,
  status             signer_status not null default 'pending',
  viewed_at          timestamptz,
  signed_at          timestamptz,
  unique (contract_id, email)
);

create table signatures (
  id                        uuid primary key default gen_random_uuid(),
  workspace_id              uuid not null references workspaces(id) on delete cascade,
  contract_id               uuid not null references contracts(id) on delete restrict,
  contract_version_id       uuid not null references contract_versions(id) on delete restrict,
  signer_id                 uuid not null unique references contract_signers(id) on delete restrict,
  legal_name                text not null,
  method                    signature_method not null,
  signature_image_path      text,             -- PNG of drawn sig (private bucket)
  typed_signature           text,
  typed_font                text,
  esign_consent_text        text not null,    -- exact ESIGN §7001(c) consumer-disclosure text shown
  esign_consent_at          timestamptz not null,
  intent_statement          text not null,    -- "By clicking Sign, I agree this is my legal signature…"
  document_sha256_at_signing text not null,   -- must equal contract_versions.content_sha256
  ip_hash                   text not null,    -- HMAC-SHA256(ip, server secret)
  user_agent                text not null,
  signed_at                 timestamptz not null default now(),
  check (method = 'typed' and typed_signature is not null or method = 'drawn' and signature_image_path is not null)
);
create trigger trg_signatures_immutable before update or delete on signatures
  for each row execute function forbid_mutation();

-- Tamper-evident audit trail: each event hashes the previous one for its contract.
create table contract_audit_events (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  contract_id  uuid not null references contracts(id) on delete restrict,
  signer_id    uuid references contract_signers(id),
  event        contract_event not null,
  occurred_at  timestamptz not null default clock_timestamp(),
  ip_hash      text,
  user_agent   text,
  metadata     jsonb not null default '{}',
  prev_hash    text,
  event_hash   text not null
);
create index on contract_audit_events (contract_id, id);

create or replace function chain_contract_audit() returns trigger language plpgsql as $$
begin
  select event_hash into new.prev_hash from contract_audit_events
   where contract_id = new.contract_id order by id desc limit 1;
  new.event_hash := encode(digest(
      coalesce(new.prev_hash, '') || new.contract_id::text || coalesce(new.signer_id::text, '') ||
      new.event::text || new.occurred_at::text || coalesce(new.ip_hash, '') || new.metadata::text, 'sha256'), 'hex');
  return new;
end $$;
create trigger trg_contract_audit_chain before insert on contract_audit_events
  for each row execute function chain_contract_audit();
create trigger trg_contract_audit_immutable before update or delete on contract_audit_events
  for each row execute function forbid_mutation();

-- =============================================================================
-- 8. CLIENT PORTAL / OPERATIONS
-- =============================================================================
create table engagements (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null references workspaces(id) on delete cascade,
  client_id                uuid not null references clients(id) on delete cascade,
  contract_id              uuid references contracts(id) on delete set null,
  service_package_id       uuid references service_packages(id) on delete set null,
  status                   engagement_status not null default 'active',
  retainer_hours_per_month numeric(6,2),
  hourly_rate_cents        int,
  starts_on                date not null,
  ends_on                  date,
  created_at               timestamptz not null default now()
);

create table time_entries (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  engagement_id uuid not null references engagements(id) on delete cascade,
  user_id       uuid references profiles(id),
  worked_on     date not null,
  minutes       int not null check (minutes > 0),
  description   text not null,
  billable      boolean not null default true,
  invoice_id    uuid,                         -- FK added below
  created_at    timestamptz not null default now()
);
create index on time_entries (engagement_id, worked_on);

create table deliverables (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references workspaces(id) on delete cascade,
  engagement_id    uuid not null references engagements(id) on delete cascade,
  title            text not null,
  description      text,
  status           deliverable_status not null default 'todo',
  due_on           date,
  link_url         text,
  file_path        text,
  visible_to_client boolean not null default true,
  created_at       timestamptz not null default now()
);

create table shared_links (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  engagement_id uuid not null references engagements(id) on delete cascade,
  label         text not null,
  url           text not null,
  created_at    timestamptz not null default now()
);

-- =============================================================================
-- 9. STRIPE CONNECT (VA ← client payments)
-- =============================================================================
create table connect_accounts (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references workspaces(id) on delete cascade,
  storefront_id      uuid unique references storefronts(id) on delete set null, -- Agency: per-VA payouts optional
  stripe_account_id  text not null unique,                                     -- acct_ (Express)
  charges_enabled    boolean not null default false,
  payouts_enabled    boolean not null default false,
  details_submitted  boolean not null default false,
  country            char(2),
  default_currency   char(3),
  updated_at         timestamptz not null default now()
);

create table invoices (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references workspaces(id) on delete cascade,
  client_id              uuid not null references clients(id) on delete restrict,
  contract_id            uuid references contracts(id) on delete set null,
  engagement_id          uuid references engagements(id) on delete set null,
  connect_account_id     uuid not null references connect_accounts(id),
  stripe_invoice_id      text unique,              -- in_ on the connected account
  number                 text,
  kind                   invoice_kind not null,
  status                 invoice_status not null default 'draft',
  currency               char(3) not null default 'USD',
  subtotal_cents         int not null default 0,
  total_cents            int not null default 0,
  application_fee_bps    int not null,             -- snapshot of tier fee at issue time
  application_fee_cents  int not null default 0,
  amount_paid_cents      int not null default 0,
  due_date               date,
  hosted_invoice_url     text,
  paid_at                timestamptz,
  created_at             timestamptz not null default now()
);
create index on invoices (workspace_id, status);
create index on invoices (client_id);
alter table time_entries add constraint time_entries_invoice_fk foreign key (invoice_id) references invoices(id) on delete set null;

create table invoice_line_items (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references workspaces(id) on delete cascade,
  invoice_id         uuid not null references invoices(id) on delete cascade,
  description        text not null,
  quantity           numeric(10,2) not null default 1,
  unit_amount_cents  int not null,
  amount_cents       int not null
);

create table payments (
  id                       uuid primary key default gen_random_uuid(),
  workspace_id             uuid not null references workspaces(id) on delete cascade,
  invoice_id               uuid references invoices(id) on delete set null,
  stripe_payment_intent_id text not null unique,
  stripe_charge_id         text,
  amount_cents             int not null,
  application_fee_cents    int not null default 0,
  status                   text not null,
  created_at               timestamptz not null default now()
);

-- =============================================================================
-- 10. ROW-LEVEL SECURITY
-- =============================================================================
do $$
declare t text;
  -- Members may read AND write.
  rw text[] := array['storefronts','custom_domains','storefront_sections','service_packages','storefront_tools',
                     'portfolio_items','testimonials','availability_rules','availability_overrides','bookings',
                     'icp_profiles','leads','lead_activities','mailboxes','campaigns','campaign_steps',
                     'campaign_enrollments','messages','clients','client_users','contracts','contract_signers',
                     'engagements','time_entries','deliverables','shared_links'];
  -- Members may only read; writes happen in SECURITY DEFINER functions / service role.
  ro text[] := array['subscriptions','usage_periods','credit_drips','credit_ledger','credit_balances','credit_topups',
                     'storefront_views','storefront_daily_stats','lead_reveals','lead_stage_history','message_events',
                     'ai_generations','contract_versions','signatures','contract_audit_events','connect_accounts',
                     'invoices','invoice_line_items','payments'];
begin
  foreach t in array rw loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_rw on %I for all to authenticated
                    using (is_workspace_member(workspace_id)) with check (is_workspace_member(workspace_id))', t);
  end loop;
  foreach t in array ro loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_ro on %I for select to authenticated using (is_workspace_member(workspace_id))', t);
  end loop;
end $$;

alter table profiles enable row level security;
create policy self_rw on profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

alter table workspaces enable row level security;
create policy member_read  on workspaces for select to authenticated using (is_workspace_member(id));
create policy admin_update on workspaces for update to authenticated using (is_workspace_admin(id))
  with check (is_workspace_admin(id));
-- plan_tier / subscription_status / stripe_customer_id must never be client-writable.
-- (A column-level REVOKE cannot override Supabase's table-level grant, so revoke all and re-grant safe columns.)
revoke update on workspaces from authenticated;
grant update (name) on workspaces to authenticated;

alter table workspace_members enable row level security;
create policy member_read  on workspace_members for select to authenticated using (is_workspace_member(workspace_id));
create policy admin_manage on workspace_members for all to authenticated
  using (is_workspace_admin(workspace_id)) with check (is_workspace_admin(workspace_id));

alter table document_templates enable row level security;
create policy read_templates on document_templates for select to authenticated
  using (workspace_id is null or is_workspace_member(workspace_id));
create policy write_templates on document_templates for all to authenticated
  using (workspace_id is not null and is_workspace_member(workspace_id))
  with check (workspace_id is not null and is_workspace_member(workspace_id));

alter table suppressions enable row level security;
create policy tenant_rw on suppressions for all to authenticated
  using (workspace_id is not null and is_workspace_member(workspace_id))
  with check (workspace_id is not null and is_workspace_member(workspace_id));

-- Catalog tables: readable by everyone.
alter table plans enable row level security;          create policy public_read on plans for select using (true);
alter table tools enable row level security;          create policy public_read on tools for select using (true);
alter table reserved_slugs enable row level security; create policy public_read on reserved_slugs for select using (true);

-- Client-portal read access (client_users authenticate with Supabase magic links).
create policy client_read on engagements  for select to authenticated using (is_client_user(client_id));
create policy client_read on invoices     for select to authenticated using (is_client_user(client_id));
create policy client_read on deliverables for select to authenticated
  using (visible_to_client and exists (select 1 from engagements e where e.id = engagement_id and is_client_user(e.client_id)));
create policy client_read on shared_links for select to authenticated
  using (exists (select 1 from engagements e where e.id = engagement_id and is_client_user(e.client_id)));
create policy client_read on contracts    for select to authenticated using (client_id is not null and is_client_user(client_id));

-- Service-role only (RLS on, zero policies): global lead pool, Stripe event log, price map.
alter table lead_companies enable row level security;
alter table lead_contacts  enable row level security;
alter table stripe_events  enable row level security;
alter table stripe_prices  enable row level security;

-- =============================================================================
-- 11. CREDIT ENGINE (all credit mutations live here)
-- =============================================================================

-- Opens a monthly usage window, expires unused monthly credits, schedules weekly drips
-- and releases tranche #1 immediately. Idempotent per (workspace, period_start).
create or replace function open_usage_period(p_workspace uuid, p_tier plan_tier, p_start timestamptz, p_end timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_plan plans; v_period uuid; v_tranches int; v_base int; v_rem int; i int; v_expired int;
begin
  select * into v_plan from plans where tier = p_tier;

  -- Idempotent replay (same Stripe period) → return the existing window.
  select id into v_period from usage_periods where workspace_id = p_workspace and period_start = p_start;
  if v_period is not null then return v_period; end if;

  -- Close any earlier window that would overlap (e.g. billing-anchor reset on resubscribe).
  update usage_periods set period_end = p_start
   where workspace_id = p_workspace and period_start < p_start and period_end > p_start;

  insert into usage_periods (workspace_id, tier, period_start, period_end, lead_quota, email_quota, ai_quota)
  values (p_workspace, p_tier, p_start, p_end, v_plan.lead_credits_monthly, v_plan.emails_monthly, v_plan.ai_generations_monthly)
  on conflict (workspace_id, period_start) do nothing
  returning id into v_period;
  if v_period is null then  -- already opened (webhook retry)
    select id into v_period from usage_periods where workspace_id = p_workspace and period_start = p_start;
    return v_period;
  end if;

  insert into credit_balances (workspace_id) values (p_workspace) on conflict do nothing;

  -- Monthly credits do not roll over: drop unreleased tranches of older periods, expire leftover balance.
  delete from credit_drips where workspace_id = p_workspace and usage_period_id <> v_period and released_at is null;

  select cb.monthly_balance into v_expired from credit_balances cb where cb.workspace_id = p_workspace for update;
  update credit_balances set monthly_balance = 0, updated_at = now() where workspace_id = p_workspace;
  if coalesce(v_expired, 0) > 0 then
    insert into credit_ledger (workspace_id, bucket, entry_type, amount, usage_period_id, reference_type, idempotency_key)
    values (p_workspace, 'monthly', 'period_expire', -v_expired, v_period, 'usage_period', 'expire:' || v_period);
  end if;

  -- Weekly tranches: ceil(days/7) releases; remainder spread over the first tranches.
  v_tranches := greatest(1, ceil(extract(epoch from (p_end - p_start)) / (7 * 86400))::int);
  v_base := v_plan.lead_credits_monthly / v_tranches;
  v_rem  := v_plan.lead_credits_monthly % v_tranches;
  for i in 0 .. v_tranches - 1 loop
    insert into credit_drips (workspace_id, usage_period_id, tranche, release_at, amount)
    values (p_workspace, v_period, i + 1, p_start + make_interval(days => 7 * i), v_base + case when i < v_rem then 1 else 0 end);
  end loop;

  perform release_due_drips(p_workspace);
  return v_period;
end $$;

-- Called hourly by pg_cron (p_workspace null = all workspaces) and inline after open_usage_period.
create or replace function release_due_drips(p_workspace uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare d record; n int := 0;
begin
  for d in
    select cd.* from credit_drips cd
     where cd.released_at is null and cd.release_at <= now()
       and (p_workspace is null or cd.workspace_id = p_workspace)
     order by cd.release_at
     for update skip locked
  loop
    insert into credit_balances (workspace_id) values (d.workspace_id) on conflict do nothing;
    update credit_balances set monthly_balance = monthly_balance + d.amount, updated_at = now()
     where workspace_id = d.workspace_id;
    insert into credit_ledger (workspace_id, bucket, entry_type, amount, usage_period_id, reference_type, reference_id, idempotency_key)
    values (d.workspace_id, 'monthly', 'drip_grant', d.amount, d.usage_period_id, 'credit_drip', d.id::text, 'drip:' || d.id);
    update credit_drips set released_at = now() where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Atomic spend: monthly bucket first, then non-expiring rollover. Raises on insufficient balance.
create or replace function consume_lead_credits(p_workspace uuid, p_amount int, p_reference_type text,
                                                p_reference_id text, p_idempotency_key text)
returns table (monthly_balance int, rollover_balance int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b credit_balances; from_monthly int; from_rollover int; v_period uuid;
begin
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  if exists (select 1 from credit_ledger where idempotency_key = p_idempotency_key || ':m'
                                         or idempotency_key = p_idempotency_key || ':r') then
    return query select cb.monthly_balance, cb.rollover_balance from credit_balances cb where cb.workspace_id = p_workspace;
    return;
  end if;

  select * into b from credit_balances where workspace_id = p_workspace for update;
  if not found or b.monthly_balance + b.rollover_balance < p_amount then
    raise exception 'insufficient_credits' using errcode = 'P0002';
  end if;

  from_monthly  := least(b.monthly_balance, p_amount);
  from_rollover := p_amount - from_monthly;
  select id into v_period from usage_periods where workspace_id = p_workspace and now() <@ tstzrange(period_start, period_end);

  update credit_balances
     set monthly_balance  = credit_balances.monthly_balance - from_monthly,
         rollover_balance = credit_balances.rollover_balance - from_rollover,
         updated_at = now()
   where workspace_id = p_workspace;

  if from_monthly > 0 then
    insert into credit_ledger (workspace_id, bucket, entry_type, amount, usage_period_id, reference_type, reference_id, idempotency_key)
    values (p_workspace, 'monthly', 'consume', -from_monthly, v_period, p_reference_type, p_reference_id, p_idempotency_key || ':m');
  end if;
  if from_rollover > 0 then
    insert into credit_ledger (workspace_id, bucket, entry_type, amount, usage_period_id, reference_type, reference_id, idempotency_key)
    values (p_workspace, 'rollover', 'consume', -from_rollover, v_period, p_reference_type, p_reference_id, p_idempotency_key || ':r');
  end if;
  update usage_periods set leads_used = leads_used + p_amount where id = v_period;

  return query select cb.monthly_balance, cb.rollover_balance from credit_balances cb where cb.workspace_id = p_workspace;
end $$;

create or replace function grant_topup_credits(p_workspace uuid, p_checkout_session text, p_credits int, p_amount_cents int)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into credit_topups (workspace_id, stripe_checkout_session_id, credits, amount_cents)
  values (p_workspace, p_checkout_session, p_credits, p_amount_cents)
  on conflict (stripe_checkout_session_id) do nothing;
  if not found then return; end if;  -- duplicate webhook

  insert into credit_balances (workspace_id) values (p_workspace) on conflict do nothing;
  update credit_balances set rollover_balance = rollover_balance + p_credits, updated_at = now() where workspace_id = p_workspace;
  insert into credit_ledger (workspace_id, bucket, entry_type, amount, reference_type, reference_id, idempotency_key)
  values (p_workspace, 'rollover', 'topup_purchase', p_credits, 'topup', p_checkout_session, 'topup:' || p_checkout_session);
end $$;

-- Generic metered counters (emails, AI generations) with quota enforcement.
create or replace function meter_usage(p_workspace uuid, p_metric text, p_amount int default 1)
returns boolean language plpgsql security definer set search_path = public as $$
declare u usage_periods;
begin
  select * into u from usage_periods
   where workspace_id = p_workspace and now() <@ tstzrange(period_start, period_end) for update;
  if not found then return false; end if;
  if p_metric = 'email' then
    if u.emails_sent + p_amount > u.email_quota then return false; end if;
    update usage_periods set emails_sent = emails_sent + p_amount where id = u.id;
  elsif p_metric = 'ai' then
    if u.ai_quota is not null and u.ai_generations_used + p_amount > u.ai_quota then return false; end if;
    update usage_periods set ai_generations_used = ai_generations_used + p_amount where id = u.id;
  else
    raise exception 'unknown metric %', p_metric;
  end if;
  return true;
end $$;

-- Annual subscribers: Stripe invoices yearly, but quotas reset monthly. Run daily via pg_cron.
create or replace function roll_annual_usage_periods() returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int := 0; last_end timestamptz;
begin
  for s in select * from subscriptions where interval = 'year' and status in ('active','trialing') loop
    select max(period_end) into last_end from usage_periods where workspace_id = s.workspace_id;
    if last_end is not null and last_end <= now() and last_end < s.current_period_end then
      perform open_usage_period(s.workspace_id, s.tier, last_end, least(last_end + interval '1 month', s.current_period_end));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Mid-period upgrade: credit (new − old) quota × fraction of the period remaining, released now,
-- and lift the period's email/AI quotas to the new tier.
create or replace function grant_upgrade_delta(p_workspace uuid, p_from_tier plan_tier, p_to_tier plan_tier, p_reference text)
returns int language plpgsql security definer set search_path = public as $$
declare u usage_periods; old_q int; new_q int; frac numeric; delta int;
begin
  select * into u from usage_periods where workspace_id = p_workspace and now() <@ tstzrange(period_start, period_end) for update;
  if not found then return 0; end if;
  select lead_credits_monthly into old_q from plans where tier = p_from_tier;
  select lead_credits_monthly into new_q from plans where tier = p_to_tier;
  frac  := extract(epoch from (u.period_end - now())) / extract(epoch from (u.period_end - u.period_start));
  delta := floor(greatest(new_q - old_q, 0) * frac);

  update usage_periods p set tier = p_to_tier, lead_quota = u.lead_quota + delta,
         email_quota = pl.emails_monthly, ai_quota = pl.ai_generations_monthly
    from plans pl where pl.tier = p_to_tier and p.id = u.id;
  if delta <= 0 then return 0; end if;

  insert into credit_drips (workspace_id, usage_period_id, tranche, release_at, amount)
  values (p_workspace, u.id, (select coalesce(max(tranche), 0) + 1 from credit_drips where usage_period_id = u.id), now(), delta)
  on conflict do nothing;
  perform release_due_drips(p_workspace);
  return delta;
end $$;

revoke execute on function open_usage_period, release_due_drips, consume_lead_credits, grant_topup_credits,
                          meter_usage, roll_annual_usage_periods, grant_upgrade_delta from public, anon, authenticated;

-- =============================================================================
-- 12. PUBLIC STOREFRONT API (anon-callable, column-whitelisted)
-- =============================================================================
create or replace function storefront_shows_badge(p_workspace uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not (p.remove_powered_by and w.subscription_status in ('active','trialing','past_due'))
    from workspaces w join plans p on p.tier = w.plan_tier where w.id = p_workspace;
$$;

create or replace function get_public_storefront(p_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'display_name', s.display_name, 'headline', s.headline,
    'value_proposition', s.value_proposition, 'bio', s.bio, 'location', s.location,
    'headshot_path', s.headshot_path, 'video_url', s.video_url, 'accent_color', s.accent_color,
    'font_preset', s.font_preset, 'timezone', s.timezone, 'booking_enabled', s.booking_enabled,
    'booking_duration_min', s.booking_duration_min, 'seo_title', s.seo_title, 'seo_description', s.seo_description,
    'show_powered_by', storefront_shows_badge(s.workspace_id),
    'custom_domain', (select d.hostname from custom_domains d where d.storefront_id = s.id and d.status = 'verified'),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'heading', x.heading, 'settings', x.settings) order by x.position)
                            from storefront_sections x where x.storefront_id = s.id and x.is_visible), '[]'),
    'packages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description,
                            'billing', p.billing, 'hours_per_month', p.hours_per_month, 'price_cents', p.price_cents,
                            'currency', p.currency, 'features', p.features, 'is_featured', p.is_featured) order by p.position)
                            from service_packages p where p.storefront_id = s.id and p.is_active), '[]'),
    'tools', coalesce((select jsonb_agg(jsonb_build_object('slug', t.slug, 'name', t.name, 'category', t.category,
                            'icon_path', t.icon_path) order by st.position)
                            from storefront_tools st join tools t on t.id = st.tool_id where st.storefront_id = s.id), '[]'),
    'portfolio', coalesce((select jsonb_agg(jsonb_build_object('id', pi.id, 'title', pi.title, 'client_label', pi.client_label,
                            'summary', pi.summary, 'outcome_metric', pi.outcome_metric, 'image_path', pi.image_path, 'url', pi.url)
                            order by pi.position) from portfolio_items pi where pi.storefront_id = s.id), '[]'),
    'testimonials', coalesce((select jsonb_agg(jsonb_build_object('id', te.id, 'author_name', te.author_name,
                            'author_title', te.author_title, 'company', te.company, 'quote', te.quote,
                            'avatar_path', te.avatar_path, 'rating', te.rating) order by te.position)
                            from testimonials te where te.storefront_id = s.id and te.is_published), '[]')
  )
  from storefronts s
  join workspaces w on w.id = s.workspace_id
  where s.slug = p_slug::citext and s.is_published
    and w.subscription_status in ('active','trialing','past_due');   -- lapsed accounts go dark
$$;

create or replace function resolve_custom_domain(p_hostname text) returns text
language sql stable security definer set search_path = public as $$
  select s.slug::text from custom_domains d
    join storefronts s on s.id = d.storefront_id
    join workspaces w on w.id = s.workspace_id
    join plans p on p.tier = w.plan_tier
   where d.hostname = lower(p_hostname)::citext and d.status = 'verified' and s.is_published and p.custom_domain;
$$;

-- Open slots for the booking widget, computed in the VA's timezone, minus confirmed bookings.
create or replace function get_available_slots(p_storefront uuid, p_from date, p_days int default 7)
returns table (slot_start timestamptz, slot_end timestamptz)
language sql stable security definer set search_path = public as $$
  with sf as (
    select * from storefronts where id = p_storefront and is_published and booking_enabled
  ), days as (
    select d::date as day from sf, generate_series(p_from, p_from + least(p_days, 31) - 1, interval '1 day') d
  ), windows as (
    select days.day,
           coalesce(o.start_time, r.start_time) as ws, coalesce(o.end_time, r.end_time) as we
      from days
      cross join sf
      left join availability_overrides o on o.storefront_id = sf.id and o.day = days.day
      left join availability_rules r on r.storefront_id = sf.id and r.weekday = extract(dow from days.day)
                                    and (o.id is null)
     where coalesce(o.is_unavailable, false) = false
  ), candidates as (
    -- local wall-clock timestamps → converted to UTC instants in the VA's timezone (DST-safe)
    select (t at time zone sf.timezone) as s,
           (t at time zone sf.timezone) + make_interval(mins => sf.booking_duration_min) as e,
           sf.*
      from windows w cross join sf,
           generate_series(w.day + w.ws, w.day + w.we - make_interval(mins => sf.booking_duration_min),
                           make_interval(mins => sf.booking_duration_min + sf.booking_buffer_min)) t
     where w.ws is not null
  )
  select c.s, c.e from candidates c
   where c.s >= now() + make_interval(hours => c.booking_notice_hours)
     and c.s <  now() + make_interval(days => c.booking_horizon_days)
     and not exists (select 1 from bookings b where b.storefront_id = c.id and b.status = 'confirmed'
                       and tstzrange(b.starts_at, b.ends_at) && tstzrange(c.s, c.e))
   order by c.s;
$$;

-- Creates booking + inbound lead atomically. Double-booking is rejected by the exclusion constraint.
create or replace function book_discovery_call(p_storefront uuid, p_starts_at timestamptz, p_name text, p_email text,
                                               p_company text, p_notes text, p_manage_token_hash text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sf storefronts; v_lead uuid; v_booking uuid;
begin
  select * into sf from storefronts where id = p_storefront and is_published and booking_enabled;
  if not found then raise exception 'booking unavailable'; end if;
  if not exists (select 1 from get_available_slots(p_storefront, (p_starts_at at time zone sf.timezone)::date, 1) g
                  where g.slot_start = p_starts_at) then
    raise exception 'slot_unavailable' using errcode = 'P0003';
  end if;

  select id into v_lead from leads where workspace_id = sf.workspace_id and email = p_email::citext limit 1;
  if v_lead is null then
    insert into leads (workspace_id, storefront_id, first_name, last_name, company_name, email, source, stage)
    values (sf.workspace_id, sf.id, split_part(p_name, ' ', 1), nullif(substr(p_name, length(split_part(p_name, ' ', 1)) + 2), ''),
            p_company, p_email, 'inbound_booking', 'discovery_call')
    returning id into v_lead;
  else
    update leads set stage = 'discovery_call', last_activity_at = now()
     where id = v_lead and stage in ('new','contacted','replied');
  end if;

  insert into bookings (workspace_id, storefront_id, lead_id, invitee_name, invitee_email, invitee_company, notes,
                        starts_at, ends_at, manage_token_hash)
  values (sf.workspace_id, sf.id, v_lead, p_name, p_email, p_company, p_notes,
          p_starts_at, p_starts_at + make_interval(mins => sf.booking_duration_min), p_manage_token_hash)
  returning id into v_booking;

  insert into lead_activities (workspace_id, lead_id, kind, body, metadata)
  values (sf.workspace_id, v_lead, 'booking', 'Discovery call booked via storefront',
          jsonb_build_object('booking_id', v_booking, 'starts_at', p_starts_at));
  return v_booking;
end $$;

grant execute on function get_public_storefront, resolve_custom_domain, get_available_slots to anon, authenticated;
-- book_discovery_call is invoked from a server action with the service role (after captcha + rate limit).
revoke execute on function book_discovery_call from public, anon, authenticated;

-- =============================================================================
-- 13. DASHBOARD READ MODEL (SECURITY INVOKER → RLS applies)
-- =============================================================================
create or replace function dashboard_overview(p_workspace uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  with up as (
    select * from usage_periods where workspace_id = p_workspace and now() <@ tstzrange(period_start, period_end)
  ), views as (
    select count(*) filter (where viewed_at >= now() - interval '30 days')                                  as last30,
           count(*) filter (where viewed_at <  now() - interval '30 days')                                  as prev30,
           count(*) filter (where viewed_at >= now() - interval '30 days' and lead_id is not null)          as from_outreach
      from storefront_views where workspace_id = p_workspace and viewed_at >= now() - interval '60 days'
  )
  select jsonb_build_object(
    'workspace',  (select jsonb_build_object('id', w.id, 'name', w.name, 'plan_tier', w.plan_tier,
                                             'subscription_status', w.subscription_status) from workspaces w where w.id = p_workspace),
    'plan',       (select to_jsonb(p) from plans p join workspaces w on w.plan_tier = p.tier where w.id = p_workspace),
    'credits',    (select jsonb_build_object('monthly', cb.monthly_balance, 'rollover', cb.rollover_balance)
                     from credit_balances cb where cb.workspace_id = p_workspace),
    'usage',      (select jsonb_build_object('period_start', up.period_start, 'period_end', up.period_end,
                                             'lead_quota', up.lead_quota, 'leads_used', up.leads_used,
                                             'email_quota', up.email_quota, 'emails_sent', up.emails_sent,
                                             'ai_quota', up.ai_quota, 'ai_generations_used', up.ai_generations_used) from up),
    'drips',      (select jsonb_build_object(
                      'released', coalesce(sum(amount) filter (where released_at is not null), 0),
                      'next_release_at', min(release_at) filter (where released_at is null),
                      'next_amount', (array_agg(amount order by release_at) filter (where released_at is null))[1])
                     from credit_drips where usage_period_id = (select id from up)),
    'pipeline',   (select coalesce(jsonb_object_agg(stage, n), '{}') from
                     (select stage, count(*) n from leads where workspace_id = p_workspace group by stage) x),
    'pipeline_value_cents', (select coalesce(sum(est_value_cents), 0) from leads
                              where workspace_id = p_workspace and stage in ('discovery_call','proposal_sent')),
    'views',      (select jsonb_build_object('last30', last30, 'prev30', prev30, 'from_outreach', from_outreach) from views),
    'views_daily',(select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'views', coalesce(v.n, 0)) order by d), '[]')
                     from generate_series(current_date - 29, current_date, interval '1 day') d
                     left join (select viewed_at::date dd, count(*) n from storefront_views
                                 where workspace_id = p_workspace and viewed_at >= current_date - 29 group by 1) v on v.dd = d::date),
    'active_campaigns', (select count(*) from campaigns where workspace_id = p_workspace and status = 'active'),
    'active_contracts', (select count(*) from contracts where workspace_id = p_workspace and archived_at is null
                           and status in ('draft','sent','viewed','partially_signed','signed')),
    'upcoming_bookings', (select count(*) from bookings where workspace_id = p_workspace and status = 'confirmed' and starts_at > now()),
    'contracts',  (select coalesce(jsonb_agg(c order by c.updated_at desc), '[]') from (
                     select ct.id, ct.title, ct.status, ct.deposit_amount_cents, ct.currency, ct.deposit_paid_at,
                            ct.sent_at, ct.updated_at,
                            coalesce(cl.company_name, cl.primary_contact_name,
                                     nullif(trim(coalesce(l.first_name,'') || ' ' || coalesce(l.last_name,'')), '')) as counterparty
                       from contracts ct
                       left join clients cl on cl.id = ct.client_id
                       left join leads l on l.id = ct.lead_id
                      where ct.workspace_id = p_workspace and ct.archived_at is null
                        and ct.status in ('draft','sent','viewed','partially_signed','signed')
                      order by ct.updated_at desc limit 8) c)
  );
$$;

-- =============================================================================
-- 14. SCHEDULED JOBS (Supabase pg_cron)
-- =============================================================================
-- select cron.schedule('release-credit-drips', '7 * * * *',  $$select release_due_drips()$$);
-- select cron.schedule('roll-annual-periods',  '17 0 * * *', $$select roll_annual_usage_periods()$$);
-- Sequence runner, domain verification and stats rollups run as HTTP crons → /api/cron/* (see docs).
