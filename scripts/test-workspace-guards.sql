-- Checks 0006_workspace_guards.sql: a signed-in user cannot reach into another workspace.
-- Run on a throwaway database that has every migration:  psql -v ON_ERROR_STOP=1 -d THROWAWAY -f scripts/test-workspace-guards.sql
begin;
create function pg_temp.refused(what text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlstate = '42501' then raise notice 'ok   refused: %', what; return; end if;
    raise exception 'FAIL %: refused for another reason: % (%)', what, sqlerrm, sqlstate;
  end;
  raise exception 'FAIL allowed: %', what;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'a@example.com'), ('00000000-0000-0000-0000-00000000000b', 'b@example.com'), ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
insert into profiles (id) select id from auth.users on conflict do nothing;
insert into workspaces (id, name, owner_id) values ('10000000-0000-0000-0000-00000000000a', 'A', '00000000-0000-0000-0000-00000000000a'), ('10000000-0000-0000-0000-00000000000b', 'B', '00000000-0000-0000-0000-00000000000b');
insert into workspace_members (workspace_id, user_id, role) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'owner'), ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'owner'), ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', 'admin');
insert into storefronts (id, workspace_id, slug, display_name, headline) values ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'va-a', 'A', 'VA'), ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b', 'va-b', 'B', 'VA');
insert into clients (id, workspace_id, primary_contact_name, primary_email) values ('30000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'Client of A', 'client@example.com');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
insert into testimonials (workspace_id, storefront_id, author_name, quote) values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'Real', 'Good');
do $$ begin raise notice 'ok   own page: a testimonial is added'; end $$;
select pg_temp.refused('a testimonial on another page', $q$insert into testimonials (workspace_id, storefront_id, author_name, quote) values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000a', 'Fake', 'Bad')$q$);
select pg_temp.refused('moving an own testimonial to another page', $q$update testimonials set storefront_id = '20000000-0000-0000-0000-00000000000a'$q$);
select pg_temp.refused('a booking that blocks another calendar', $q$insert into bookings (workspace_id, storefront_id, invitee_name, invitee_email, starts_at, ends_at, manage_token_hash) values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000a', 'x', 'x@example.com', now(), now() + interval '9 days', 'x')$q$);
select pg_temp.refused('becoming a client user of another client', $q$insert into client_users (workspace_id, client_id, auth_user_id, email) values ('10000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'b@example.com')$q$);
select pg_temp.refused('a domain marked verified by its own user', $q$insert into custom_domains (workspace_id, storefront_id, hostname, status) values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'example.com', 'verified')$q$);
insert into custom_domains (workspace_id, storefront_id, hostname) values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'example.com');
select pg_temp.refused('verifying it afterwards', $q$update custom_domains set status = 'verified'$q$);
-- the admin of B
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true), set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
update workspace_members set role = 'member' where role = 'owner';
delete from workspace_members where role = 'owner';
select pg_temp.refused('an admin making themselves owner', $q$update workspace_members set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c'$q$);
reset role;
do $$ begin
  if (select count(*) from workspace_members where role = 'owner' and workspace_id in ('10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b')) <> 2 then raise exception 'FAIL an owner was demoted or removed'; end if;
  if (select count(*) from pg_trigger where tgname = 'trg_same_workspace') < 30 then raise exception 'FAIL too few tables are guarded'; end if;
  raise notice 'ok   owners stay; % tables guarded', (select count(*) from pg_trigger where tgname = 'trg_same_workspace');
end $$;
rollback;
