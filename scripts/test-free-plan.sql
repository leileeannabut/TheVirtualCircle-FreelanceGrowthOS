-- Checks 0008_free_plan.sql. Run on a throwaway database that has every migration:
--   psql -v ON_ERROR_STOP=1 -d THROWAWAY -f scripts/test-free-plan.sql
begin;
create function pg_temp.ok(good boolean, what text) returns void language plpgsql as $$
begin if good is not true then raise exception 'FAIL %', what; end if; raise notice 'ok   %', what; end $$;
create function pg_temp.refused(what text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when sqlstate 'P0001' then raise notice 'ok   refused: %', what; return; end;
  raise exception 'FAIL allowed: %', what;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'f@example.com');
insert into profiles (id) select id from auth.users on conflict do nothing;
insert into workspaces (id, name, owner_id) values ('10000000-0000-0000-0000-0000000000f1', 'F', '00000000-0000-0000-0000-0000000000f1');
insert into workspace_members (workspace_id, user_id, role) values ('10000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f1', 'owner');
\set ws '''10000000-0000-0000-0000-0000000000f1'''
select pg_temp.ok((select plan_tier = 'free' and subscription_status = 'active' from workspaces where id = :ws), 'a new workspace is on Free');
insert into storefronts (id, workspace_id, slug, display_name, headline, created_at) values ('20000000-0000-0000-0000-0000000000f1', :ws, 'free-va', 'F', 'VA', now() - interval '1 day');
select pg_temp.ok(get_public_storefront('free-va') is null, 'a draft is not public');
update storefronts set is_published = true where slug = 'free-va';
select pg_temp.ok((get_public_storefront('free-va') ->> 'show_powered_by')::boolean, 'a Free storefront is public, with the badge');
select pg_temp.refused('a second storefront on Free', format('insert into storefronts (workspace_id, slug, display_name, headline) values (%L, ''free-va-2'', ''F'', ''VA'')', :ws));
insert into funnels (id, workspace_id, storefront_id, slug, name, goal) values ('40000000-0000-0000-0000-0000000000f1', :ws, '20000000-0000-0000-0000-0000000000f1', 'call', 'Call', 'book_call');
select pg_temp.refused('publishing a funnel on Free', 'update funnels set status = ''published'' where id = ''40000000-0000-0000-0000-0000000000f1''');
select pg_temp.ok(not meter_usage(:ws, 'email') and not meter_usage(:ws, 'ai'), 'no email or AI allowance on Free');

update workspaces set plan_tier = 'agency' where id = :ws;
select open_usage_period(:ws, 'agency', now() - interval '3 days', now() + interval '27 days') is not null as opened;
select pg_temp.ok(meter_usage(:ws, 'email'), 'a paid plan has its email allowance');
insert into storefronts (workspace_id, slug, display_name, headline) values (:ws, 'free-va-2', 'F', 'VA');
update storefronts set is_published = true where slug = 'free-va-2';
update funnels set status = 'published' where id = '40000000-0000-0000-0000-0000000000f1';

update workspaces set plan_tier = 'free', subscription_status = 'active' where id = :ws;
select pg_temp.ok(get_public_storefront('free-va') is not null, 'after the plan ends the first storefront stays online');
select pg_temp.ok(get_public_storefront('free-va-2') is null, 'the extra storefront goes offline');
select pg_temp.ok((select status = 'draft' from funnels where id = '40000000-0000-0000-0000-0000000000f1'), 'the funnel is a draft again');
select pg_temp.ok((select count(*) = 2 from storefronts where workspace_id = :ws), 'nothing is deleted');
select pg_temp.ok(not exists (select 1 from credit_drips where workspace_id = :ws and released_at is null), 'no more credits are released');
select pg_temp.ok(not meter_usage(:ws, 'email'), 'the email allowance ends');
select pg_temp.refused('switching the extra storefront on again', 'update storefronts set is_published = true where slug = ''free-va-2''');
rollback;
