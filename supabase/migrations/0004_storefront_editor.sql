-- =============================================================================
-- The Virtual Circle · 0004 · Storefront editor
--   save_storefront(): one transactional save for the editor (profile, brand,
--   booking settings, packages, tools, weekly hours, publish flag).
--   SECURITY INVOKER: every statement runs under the caller's RLS.
-- =============================================================================

-- Public bucket for headshots / portfolio images (Supabase only; skipped on plain Postgres).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('public', 'public', true, 5242880, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do nothing;
  end if;
end $$;

/*
 p = {
   "slug": "jane-doe", "display_name": "...", "headline": "...", "value_proposition": "...", "bio": "...",
   "location": "...", "timezone": "America/Chicago", "video_url": "https://...", "headshot_path": "public/headshots/...",
   "accent_color": "#0D1B2A", "font_preset": "modern", "seo_title": "...", "seo_description": "...",
   "booking_enabled": true, "booking_duration_min": 30, "booking_buffer_min": 15,
   "booking_notice_hours": 12, "booking_horizon_days": 21, "is_published": true,
   "packages": [{"id": "uuid|null", "name": "...", "description": "...", "billing": "monthly_retainer",
                 "hours_per_month": 20, "price_cents": 60000, "features": ["..."], "deposit_percent": 50,
                 "is_featured": true}],
   "tools": ["notion", "hubspot"],
   "availability": [{"weekday": 1, "start": "09:00", "end": "17:00"}]
 }
 Returns the (possibly new) slug.
*/
create or replace function save_storefront(p_storefront uuid, p jsonb) returns text
language plpgsql security invoker set search_path = public as $$
#variable_conflict use_column
declare
  ws uuid;
  v_slug citext := lower(p->>'slug');
  keep uuid[];
  pkg jsonb;
  i int := 0;
begin
  select workspace_id into ws from storefronts where id = p_storefront for update;   -- RLS: members only
  if ws is null then raise exception 'storefront not found' using errcode = 'P0002'; end if;

  if not is_slug_available(v_slug, p_storefront) then
    raise exception 'slug "%" is not available', v_slug using errcode = '23505';
  end if;

  update storefronts set
    slug                 = v_slug,
    display_name         = p->>'display_name',
    headline             = p->>'headline',
    value_proposition    = nullif(p->>'value_proposition', ''),
    bio                  = nullif(p->>'bio', ''),
    location             = nullif(p->>'location', ''),
    timezone             = p->>'timezone',
    video_url            = nullif(p->>'video_url', ''),
    headshot_path        = nullif(p->>'headshot_path', ''),
    accent_color         = p->>'accent_color',
    font_preset          = p->>'font_preset',
    seo_title            = nullif(p->>'seo_title', ''),
    seo_description      = nullif(p->>'seo_description', ''),
    booking_enabled      = (p->>'booking_enabled')::boolean,
    booking_duration_min = (p->>'booking_duration_min')::int,
    booking_buffer_min   = (p->>'booking_buffer_min')::int,
    booking_notice_hours = (p->>'booking_notice_hours')::int,
    booking_horizon_days = (p->>'booking_horizon_days')::int,
    is_published         = (p->>'is_published')::boolean
  where id = p_storefront;

  -- Packages: update by id (scoped to this storefront), insert new, delete the rest.
  select coalesce(array_agg((x->>'id')::uuid), '{}') into keep
    from jsonb_array_elements(coalesce(p->'packages', '[]')) x where nullif(x->>'id', '') is not null;
  delete from service_packages where storefront_id = p_storefront and id <> all (keep);

  for pkg in select * from jsonb_array_elements(coalesce(p->'packages', '[]')) loop
    if nullif(pkg->>'id', '') is not null then
      update service_packages set
        name = pkg->>'name', description = nullif(pkg->>'description', ''),
        billing = (pkg->>'billing')::package_billing,
        hours_per_month = nullif(pkg->>'hours_per_month', '')::numeric,
        price_cents = (pkg->>'price_cents')::int,
        features = array(select jsonb_array_elements_text(coalesce(pkg->'features', '[]'))),
        deposit_percent = coalesce((pkg->>'deposit_percent')::smallint, 50),
        is_featured = coalesce((pkg->>'is_featured')::boolean, false),
        is_active = true, position = i
      where id = (pkg->>'id')::uuid and storefront_id = p_storefront;
      if not found then raise exception 'package % not found', pkg->>'id' using errcode = 'P0002'; end if;
    else
      insert into service_packages (workspace_id, storefront_id, name, description, billing, hours_per_month,
                                    price_cents, features, deposit_percent, is_featured, position)
      values (ws, p_storefront, pkg->>'name', nullif(pkg->>'description', ''), (pkg->>'billing')::package_billing,
              nullif(pkg->>'hours_per_month', '')::numeric, (pkg->>'price_cents')::int,
              array(select jsonb_array_elements_text(coalesce(pkg->'features', '[]'))),
              coalesce((pkg->>'deposit_percent')::smallint, 50), coalesce((pkg->>'is_featured')::boolean, false), i);
    end if;
    i := i + 1;
  end loop;

  -- Tools: replace, keeping the editor's order. Unknown slugs are ignored.
  delete from storefront_tools where storefront_id = p_storefront;
  insert into storefront_tools (storefront_id, workspace_id, tool_id, position)
  select p_storefront, ws, t.id, (s.ord - 1)::smallint
    from jsonb_array_elements_text(coalesce(p->'tools', '[]')) with ordinality s(slug, ord)
    join tools t on t.slug = s.slug::citext
  on conflict do nothing;

  perform set_availability(p_storefront, coalesce(p->'availability', '[]'));
  return v_slug;
end $$;
revoke execute on function save_storefront from public, anon;
grant execute on function save_storefront to authenticated;
