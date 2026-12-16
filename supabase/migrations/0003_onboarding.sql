-- =============================================================================
-- The Virtual Circle — signup, onboarding wizard & tools catalog
-- =============================================================================

-- Answers from the onboarding wizard are kept so the VA can regenerate copy later.
alter table workspaces add column onboarding_profile jsonb;
-- Viral loop attribution: "Powered by" badge → signup (?ref=<slug>).
alter table workspaces add column referred_by_storefront_id uuid references storefronts(id) on delete set null;

-- ── Profile row for every new auth user (standard Supabase pattern) ───────────
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, avatar_url)
  values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ── First login: create the caller's workspace (RLS has no INSERT policy on workspaces) ──
create or replace function bootstrap_workspace(p_name text, p_ref_slug text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); ws uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  select m.workspace_id into ws from workspace_members m where m.user_id = uid and m.role = 'owner' limit 1;
  if ws is not null then return ws; end if;   -- idempotent

  insert into profiles (id) values (uid) on conflict (id) do nothing;
  insert into workspaces (name, owner_id, referred_by_storefront_id)
  values (coalesce(nullif(trim(p_name), ''), 'My VA business'), uid,
          (select id from storefronts where slug = nullif(p_ref_slug, '')::citext))
  returning id into ws;
  insert into workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  insert into credit_balances (workspace_id) values (ws);
  return ws;
end $$;
revoke execute on function bootstrap_workspace from public, anon;
grant execute on function bootstrap_workspace to authenticated;

-- ── Tools catalog (badge grid) ───────────────────────────────────────────────
insert into tools (slug, name, category) values
  ('google-workspace','Google Workspace','Productivity'), ('microsoft-365','Microsoft 365','Productivity'),
  ('notion','Notion','Productivity'), ('airtable','Airtable','Productivity'),
  ('asana','Asana','Project management'), ('clickup','ClickUp','Project management'),
  ('trello','Trello','Project management'), ('monday','monday.com','Project management'),
  ('slack','Slack','Communication'), ('zoom','Zoom','Communication'),
  ('calendly','Calendly','Scheduling'), ('hubspot','HubSpot','CRM'), ('salesforce','Salesforce','CRM'),
  ('gohighlevel','HighLevel','CRM'), ('dubsado','Dubsado','CRM'), ('honeybook','HoneyBook','CRM'),
  ('quickbooks','QuickBooks','Finance'), ('xero','Xero','Finance'), ('stripe','Stripe','Finance'),
  ('shopify','Shopify','E-commerce'), ('woocommerce','WooCommerce','E-commerce'), ('amazon-seller-central','Amazon Seller Central','E-commerce'),
  ('canva','Canva','Content'), ('later','Later','Content'), ('buffer','Buffer','Content'),
  ('mailchimp','Mailchimp','Email marketing'), ('kit','Kit (ConvertKit)','Email marketing'),
  ('zapier','Zapier','Automation'), ('make','Make','Automation'),
  ('zendesk','Zendesk','Customer support'), ('gorgias','Gorgias','Customer support'),
  ('wordpress','WordPress','Web'), ('kajabi','Kajabi','Courses'), ('follow-up-boss','Follow Up Boss','Real estate'),
  ('dotloop','dotloop','Real estate')
on conflict (slug) do nothing;

-- ── Finish onboarding in ONE transaction: storefront + packages + tools + booking
--    hours + default sections + a draft outreach campaign. ───────────────────────
-- p: {"display_name","slug","headline","value_proposition","bio","location","timezone","accent_color",
--     "seo_description","tools":[slug],"packages":[{name,description,billing,hours_per_month,price_cents,features,is_featured}],
--     "outreach":{"subject","body","follow_up_body"},"answers":{...}}
create or replace function complete_onboarding(p_workspace uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare sf uuid; v_slug text; base text; n int := 1; pkg jsonb; i int := 0; camp uuid;
begin
  if not is_workspace_admin(p_workspace) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from workspaces where id = p_workspace and onboarding_completed_at is not null) then
    select id into sf from storefronts where workspace_id = p_workspace order by created_at limit 1;
    return sf;   -- idempotent: double-submit returns the existing storefront
  end if;

  -- Unique, non-reserved slug: jane-doe, jane-doe-2, …
  base := left(regexp_replace(regexp_replace(lower(coalesce(p->>'slug', p->>'display_name', 'va')), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 36);
  if length(base) < 3 then base := base || '-va'; end if;
  v_slug := base;
  while exists (select 1 from storefronts where slug = v_slug::citext) or exists (select 1 from reserved_slugs where slug = v_slug::citext) loop
    n := n + 1; v_slug := base || '-' || n;
  end loop;

  insert into storefronts (workspace_id, owner_user_id, slug, display_name, headline, value_proposition, bio, location,
                           timezone, accent_color, seo_description, is_published)
  values (p_workspace, auth.uid(), v_slug, p->>'display_name', p->>'headline', p->>'value_proposition', p->>'bio',
          nullif(p->>'location', ''), coalesce(nullif(p->>'timezone', ''), 'America/New_York'),
          coalesce(nullif(p->>'accent_color', ''), '#0D1B2A'), p->>'seo_description', false)
  returning id into sf;

  for pkg in select * from jsonb_array_elements(coalesce(p->'packages', '[]')) loop
    insert into service_packages (workspace_id, storefront_id, name, description, billing, hours_per_month, price_cents,
                                  features, is_featured, position)
    values (p_workspace, sf, pkg->>'name', pkg->>'description', (pkg->>'billing')::package_billing,
            nullif(pkg->>'hours_per_month', '')::numeric, (pkg->>'price_cents')::int,
            coalesce((select array_agg(x) from jsonb_array_elements_text(pkg->'features') x), '{}'),
            coalesce((pkg->>'is_featured')::boolean, false), i);
    i := i + 1;
  end loop;

  insert into storefront_tools (storefront_id, workspace_id, tool_id, position)
  select sf, p_workspace, t.id, row_number() over () - 1
    from jsonb_array_elements_text(coalesce(p->'tools', '[]')) s(slug) join tools t on t.slug = s.slug::citext
  on conflict do nothing;

  -- Default booking hours: Mon–Fri 09:00–17:00 in the VA's timezone (editable).
  insert into availability_rules (workspace_id, storefront_id, weekday, start_time, end_time)
  select p_workspace, sf, d, '09:00', '17:00' from generate_series(1, 5) d;

  insert into storefront_sections (workspace_id, storefront_id, kind, position)
  select p_workspace, sf, k::section_kind, o - 1
    from unnest(array['hero','video','tools','packages','portfolio','testimonials','booking']) with ordinality u(k, o);

  -- Draft outreach campaign pre-filled with the generated templates (activated later by the VA).
  if p ? 'outreach' then
    insert into campaigns (workspace_id, storefront_id, name, status)
    values (p_workspace, sf, 'First outreach (AI draft)', 'draft') returning id into camp;
    insert into campaign_steps (workspace_id, campaign_id, position, channel, delay_days, subject_template, body_template)
    values (p_workspace, camp, 1, 'email', 0, p->'outreach'->>'subject', p->'outreach'->>'body'),
           (p_workspace, camp, 2, 'email', 3, null, p->'outreach'->>'follow_up_body');
  end if;

  update workspaces set name = coalesce(nullif(p->>'display_name', ''), name),
                        onboarding_profile = p->'answers', onboarding_completed_at = now()
   where id = p_workspace;
  return sf;
end $$;
revoke execute on function complete_onboarding from public, anon;
grant execute on function complete_onboarding to authenticated;

-- Slug availability for the storefront editor (anon-safe: reveals only taken/free).
create or replace function is_slug_available(p_slug text, p_storefront uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select p_slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'
     and not exists (select 1 from reserved_slugs where slug = p_slug::citext)
     and not exists (select 1 from storefronts where slug = p_slug::citext and id is distinct from p_storefront);
$$;
grant execute on function is_slug_available to authenticated;

-- Weekly hours editor: replace a storefront's rules atomically.
-- p_rules: [{"weekday":1,"start":"09:00","end":"17:00"}, ...]
create or replace function set_availability(p_storefront uuid, p_rules jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare ws uuid;
begin
  select workspace_id into ws from storefronts where id = p_storefront;   -- RLS: members only
  if ws is null then raise exception 'storefront not found'; end if;
  delete from availability_rules where storefront_id = p_storefront;
  insert into availability_rules (workspace_id, storefront_id, weekday, start_time, end_time)
  select ws, p_storefront, (r->>'weekday')::smallint, (r->>'start')::time, (r->>'end')::time
    from jsonb_array_elements(p_rules) r;
end $$;
