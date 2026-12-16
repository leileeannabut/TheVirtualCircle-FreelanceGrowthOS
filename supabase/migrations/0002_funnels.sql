-- =============================================================================
-- The Virtual Circle — Built-in Funnel Builder
--
-- A funnel is an ordered set of steps served on the VA's storefront host:
--   thevirtualcircle.com/jane-doe/f/<funnel>/<step>     or     janedoe.com/f/<funnel>/<step>
-- Each step has 1+ content variants (block JSON) for A/B testing. Opt-ins become CRM
-- leads and are enrolled automatically in the funnel's nurture campaign. Application
-- steps can route unqualified visitors to a different step.
-- =============================================================================

alter type lead_source add value if not exists 'funnel';

create type funnel_goal       as enum ('book_call', 'lead_magnet', 'application', 'paid_offer');
create type funnel_status     as enum ('draft', 'published', 'archived');
create type funnel_step_kind  as enum ('landing', 'optin', 'lead_magnet', 'application', 'booking', 'checkout', 'thank_you');
create type funnel_event_kind as enum ('view', 'submit', 'book', 'pay');

-- Tier entitlements
alter table plans add column funnels_limit int;                                   -- published funnels; null = unlimited
alter table plans add column funnel_ab_testing boolean not null default false;
update plans set funnels_limit     = case tier when 'starter' then 1 when 'growth' then 5 else null end,
                 funnel_ab_testing = (tier <> 'starter');

create table lead_magnets (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  title         text not null,
  description   text,
  file_path     text,                 -- private bucket; delivered by short-lived signed URL
  external_url  text,
  created_at    timestamptz not null default now(),
  check (file_path is not null or external_url is not null)
);

create table funnels (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         uuid not null references workspaces(id) on delete cascade,
  storefront_id        uuid not null references storefronts(id) on delete cascade,
  slug                 citext not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name                 text not null,
  goal                 funnel_goal not null,
  status               funnel_status not null default 'draft',
  template_key         text,
  nurture_campaign_id  uuid references campaigns(id) on delete set null,   -- opt-ins auto-enrolled here
  lead_magnet_id       uuid references lead_magnets(id) on delete set null,
  seo_title            text,
  seo_description      text,
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (storefront_id, slug)
);
create index on funnels (workspace_id, status);
create trigger trg_funnels_updated before update on funnels for each row execute function set_updated_at();

-- Outreach emails can point at a funnel instead of the storefront home.
alter table campaigns add column landing_funnel_id uuid references funnels(id) on delete set null;

create table funnel_steps (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  funnel_id     uuid not null references funnels(id) on delete cascade,
  position      smallint not null,
  kind          funnel_step_kind not null,
  slug          citext not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name          text not null,
  -- {"next": "<step slug>", "qualify": {"rules": [{"field": "budget", "anyOf": ["$2,500+"]}], "onFail": "not-yet"}}
  settings      jsonb not null default '{}',
  unique (funnel_id, position) deferrable initially deferred,     -- allows reordering in one transaction
  unique (funnel_id, slug)
);

create table funnel_step_variants (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  step_id       uuid not null references funnel_steps(id) on delete cascade,
  label         text not null default 'A',
  weight        smallint not null default 100 check (weight between 0 and 100),
  content       jsonb not null,       -- {"blocks": [...]} validated by lib/funnels/blocks.ts
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (step_id, label)
);
create trigger trg_variants_updated before update on funnel_step_variants for each row execute function set_updated_at();

create table funnel_events (
  id            bigint generated always as identity primary key,
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  funnel_id     uuid not null references funnels(id) on delete cascade,
  step_id       uuid not null references funnel_steps(id) on delete cascade,
  variant_id    uuid references funnel_step_variants(id) on delete set null,
  visitor_id    uuid not null,        -- first-party cookie tvc_vid (no PII)
  kind          funnel_event_kind not null,
  lead_id       uuid references leads(id) on delete set null,
  utm_source    text,
  occurred_at   timestamptz not null default now()
);
create index on funnel_events (funnel_id, occurred_at);
-- One counted view per visitor per step → conversion math uses unique visitors.
create unique index funnel_events_one_view on funnel_events (step_id, visitor_id) where kind = 'view';

create table funnel_submissions (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references workspaces(id) on delete cascade,
  funnel_id     uuid not null references funnels(id) on delete cascade,
  step_id       uuid not null references funnel_steps(id) on delete cascade,
  variant_id    uuid references funnel_step_variants(id) on delete set null,
  lead_id       uuid references leads(id) on delete set null,
  visitor_id    uuid not null,
  answers       jsonb not null default '{}',
  qualified     boolean,
  created_at    timestamptz not null default now()
);
create index on funnel_submissions (funnel_id, created_at desc);
create index on funnel_submissions (funnel_id, visitor_id);

-- ── Tier gates ───────────────────────────────────────────────────────────────
create or replace function enforce_funnel_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  if new.status <> 'published' or (tg_op = 'UPDATE' and old.status = 'published') then return new; end if;
  select p.funnels_limit into lim from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id;
  if lim is not null then
    select count(*) into cnt from funnels where workspace_id = new.workspace_id and status = 'published' and id <> new.id;
    if cnt >= lim then raise exception 'published funnel limit (%) reached — upgrade for more funnels', lim using errcode = 'P0001'; end if;
  end if;
  new.published_at := coalesce(new.published_at, now());
  return new;
end $$;
create trigger trg_funnel_limit before insert or update of status on funnels for each row execute function enforce_funnel_limit();

create or replace function enforce_ab_testing() returns trigger
language plpgsql security definer set search_path = public as $$
declare allowed boolean;
begin
  select p.funnel_ab_testing into allowed from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id;
  if not allowed and exists (select 1 from funnel_step_variants where step_id = new.step_id and id <> new.id) then
    raise exception 'A/B testing is available on Growth and Agency plans' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_ab_testing before insert on funnel_step_variants for each row execute function enforce_ab_testing();

-- ── RLS ──────────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['lead_magnets','funnels','funnel_steps','funnel_step_variants'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_rw on %I for all to authenticated
                    using (is_workspace_member(workspace_id)) with check (is_workspace_member(workspace_id))', t);
  end loop;
  foreach t in array array['funnel_events','funnel_submissions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_ro on %I for select to authenticated using (is_workspace_member(workspace_id))', t);
  end loop;
end $$;

-- =============================================================================
-- Builder API (SECURITY INVOKER → RLS applies; one transaction per funnel)
-- =============================================================================
-- p_payload: {"slug","name","goal","template_key","steps":[{"kind","slug","name","settings","content"}]}
create or replace function create_funnel(p_storefront uuid, p_payload jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_ws uuid; v_funnel uuid; v_step uuid; s jsonb; i int := 0; v_slug text; n int := 1;
begin
  select workspace_id into v_ws from storefronts where id = p_storefront;   -- RLS: must be a member
  if v_ws is null then raise exception 'storefront not found'; end if;

  v_slug := p_payload->>'slug';
  while exists (select 1 from funnels where storefront_id = p_storefront and slug = v_slug::citext) loop
    n := n + 1; v_slug := (p_payload->>'slug') || '-' || n;
  end loop;

  insert into funnels (workspace_id, storefront_id, slug, name, goal, template_key)
  values (v_ws, p_storefront, v_slug, p_payload->>'name', (p_payload->>'goal')::funnel_goal, p_payload->>'template_key')
  returning id into v_funnel;

  for s in select * from jsonb_array_elements(p_payload->'steps') loop
    i := i + 1;
    insert into funnel_steps (workspace_id, funnel_id, position, kind, slug, name, settings)
    values (v_ws, v_funnel, i, (s->>'kind')::funnel_step_kind, s->>'slug', s->>'name', coalesce(s->'settings', '{}'))
    returning id into v_step;
    insert into funnel_step_variants (workspace_id, step_id, label, content) values (v_ws, v_step, 'A', s->'content');
  end loop;
  return v_funnel;
end $$;

-- Step-by-step, variant-level analytics for the designer + dashboard.
create or replace function funnel_stats(p_funnel uuid, p_since timestamptz default now() - interval '30 days')
returns jsonb language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'step_id', st.id, 'slug', st.slug, 'name', st.name, 'kind', st.kind, 'position', st.position,
           'visitors',  (select count(distinct e.visitor_id) from funnel_events e where e.step_id = st.id and e.kind = 'view'   and e.occurred_at >= p_since),
           'submits',   (select count(distinct e.visitor_id) from funnel_events e where e.step_id = st.id and e.kind = 'submit' and e.occurred_at >= p_since),
           'bookings',  (select count(*)                     from funnel_events e where e.step_id = st.id and e.kind = 'book'   and e.occurred_at >= p_since),
           'variants',  (select coalesce(jsonb_agg(jsonb_build_object(
                             'variant_id', v.id, 'label', v.label, 'weight', v.weight, 'is_active', v.is_active,
                             'visitors', (select count(distinct e.visitor_id) from funnel_events e where e.variant_id = v.id and e.kind = 'view'   and e.occurred_at >= p_since),
                             'converted',(select count(distinct e.visitor_id) from funnel_events e where e.variant_id = v.id and e.kind in ('submit','book','pay') and e.occurred_at >= p_since)
                           ) order by v.label), '[]') from funnel_step_variants v where v.step_id = st.id)
         ) order by st.position), '[]')
    from funnel_steps st where st.funnel_id = p_funnel;
$$;

-- =============================================================================
-- Public runtime API
-- =============================================================================
create or replace function get_public_funnel(p_storefront_slug text, p_funnel_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', f.id, 'slug', f.slug, 'name', f.name, 'goal', f.goal,
    'seo_title', f.seo_title, 'seo_description', f.seo_description,
    'has_lead_magnet', f.lead_magnet_id is not null,
    'storefront', jsonb_build_object(
        'id', s.id, 'slug', s.slug, 'display_name', s.display_name, 'headline', s.headline,
        'accent_color', s.accent_color, 'font_preset', s.font_preset, 'timezone', s.timezone,
        'booking_enabled', s.booking_enabled, 'booking_duration_min', s.booking_duration_min,
        'show_powered_by', storefront_shows_badge(s.workspace_id),
        'custom_domain', (select d.hostname from custom_domains d where d.storefront_id = s.id and d.status = 'verified'),
        'packages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description,
                      'billing', p.billing, 'hours_per_month', p.hours_per_month, 'price_cents', p.price_cents,
                      'currency', p.currency, 'features', p.features, 'deposit_percent', p.deposit_percent) order by p.position)
                      from service_packages p where p.storefront_id = s.id and p.is_active), '[]')),
    'steps', (select jsonb_agg(jsonb_build_object(
                 'id', st.id, 'slug', st.slug, 'kind', st.kind, 'name', st.name, 'position', st.position, 'settings', st.settings,
                 'variants', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'label', v.label, 'weight', v.weight,
                                                                           'content', v.content) order by v.label), '[]')
                                from funnel_step_variants v where v.step_id = st.id and v.is_active and v.weight > 0)
               ) order by st.position) from funnel_steps st where st.funnel_id = f.id)
  )
  from funnels f
  join storefronts s on s.id = f.storefront_id
  join workspaces w on w.id = s.workspace_id
  where s.slug = p_storefront_slug::citext and f.slug = p_funnel_slug::citext
    and f.status = 'published' and s.is_published
    and w.subscription_status in ('active','trialing','past_due');
$$;
grant execute on function get_public_funnel to anon, authenticated;

create or replace function record_funnel_event(p_step uuid, p_variant uuid, p_visitor uuid, p_kind funnel_event_kind,
                                               p_lead uuid default null, p_utm_source text default null)
returns void language sql security definer set search_path = public as $$
  insert into funnel_events (workspace_id, funnel_id, step_id, variant_id, visitor_id, kind, lead_id, utm_source)
  select st.workspace_id, st.funnel_id, st.id,
         (select v.id from funnel_step_variants v where v.id = p_variant and v.step_id = st.id),
         p_visitor, p_kind, p_lead, left(p_utm_source, 100)
    from funnel_steps st join funnels f on f.id = st.funnel_id
   where st.id = p_step and f.status = 'published'
  on conflict do nothing;
$$;

-- Opt-in / application submit: upsert lead → store answers → count conversion → enrol in nurture.
create or replace function submit_funnel_step(p_step uuid, p_variant uuid, p_visitor uuid, p_name text, p_email text,
                                              p_company text, p_answers jsonb, p_qualified boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare st funnel_steps; f funnels; c campaigns; v_lead uuid; v_token text; v_first text;
begin
  select * into st from funnel_steps where id = p_step;
  select * into f from funnels where id = st.funnel_id and status = 'published';
  if not found then raise exception 'funnel unavailable'; end if;

  if p_email is not null then
    select id, tracking_token into v_lead, v_token from leads where workspace_id = f.workspace_id and email = p_email::citext limit 1;
    v_first := nullif(split_part(coalesce(p_name, ''), ' ', 1), '');
    if v_lead is null then
      insert into leads (workspace_id, storefront_id, first_name, last_name, company_name, email, source, stage, last_activity_at)
      values (f.workspace_id, f.storefront_id, v_first, nullif(substr(p_name, length(v_first) + 2), ''), p_company,
              p_email, 'funnel', 'new', now())
      returning id, tracking_token into v_lead, v_token;
    else
      update leads set first_name = coalesce(first_name, v_first), company_name = coalesce(company_name, p_company),
                       last_activity_at = now() where id = v_lead;
    end if;

    insert into lead_activities (workspace_id, lead_id, kind, body, metadata)
    values (f.workspace_id, v_lead, 'funnel_submit', 'Submitted "' || st.name || '" in funnel "' || f.name || '"',
            jsonb_build_object('funnel_id', f.id, 'step_id', st.id, 'qualified', p_qualified, 'answers', p_answers));

    -- Nurture hand-off: only active campaigns, never for suppressed addresses.
    select * into c from campaigns where id = f.nurture_campaign_id and status = 'active';
    if found and not exists (select 1 from suppressions s where s.email = p_email::citext
                                and (s.workspace_id is null or s.workspace_id = f.workspace_id)) then
      insert into campaign_enrollments (workspace_id, campaign_id, lead_id, next_run_at)
      values (f.workspace_id, c.id, v_lead, now())
      on conflict (campaign_id, lead_id) do nothing;
    end if;
  end if;

  insert into funnel_submissions (workspace_id, funnel_id, step_id, variant_id, lead_id, visitor_id, answers, qualified)
  values (f.workspace_id, f.id, st.id,
          (select v.id from funnel_step_variants v where v.id = p_variant and v.step_id = st.id),
          v_lead, p_visitor, coalesce(p_answers, '{}'), p_qualified);
  perform record_funnel_event(p_step, p_variant, p_visitor, 'submit', v_lead);

  return jsonb_build_object('lead_id', v_lead, 'tracking_token', v_token);
end $$;

-- Lead-magnet delivery only to visitors who actually opted in to this funnel.
create or replace function get_lead_magnet_for_visitor(p_funnel uuid, p_visitor uuid)
returns table (title text, file_path text, external_url text)
language sql stable security definer set search_path = public as $$
  select lm.title, lm.file_path, lm.external_url
    from funnels f join lead_magnets lm on lm.id = f.lead_magnet_id
   where f.id = p_funnel and f.status = 'published'
     and exists (select 1 from funnel_submissions s where s.funnel_id = f.id and s.visitor_id = p_visitor);
$$;

revoke execute on function record_funnel_event, submit_funnel_step, get_lead_magnet_for_visitor from public, anon, authenticated;
