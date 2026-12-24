-- Checks 0009_workspace_tools.sql. Run on a throwaway database that has every migration:
--   psql -v ON_ERROR_STOP=1 -d THROWAWAY -f scripts/test-workspace-tools.sql
begin;
create schema t; grant usage on schema t to authenticated, service_role, anon;
create function t.ok(good boolean, what text) returns void language plpgsql as $$
begin if good is not true then raise exception 'FAIL %', what; end if; raise notice 'ok   %', what; end $$;
create function t.refused(what text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when sqlstate 'P0001' or sqlstate '42501' then raise notice 'ok   refused: % (%)', what, sqlerrm; return; end;
  raise exception 'FAIL allowed: %', what;
end $$;
create table t.v (k text primary key, v text); grant all on t.v to authenticated, service_role;
create function t.get(k text) returns text language sql as $$ select v from t.v where v.k = $1 $$;
create function t.put(k text, v text) returns void language sql as $$ insert into t.v values ($1, $2) on conflict on constraint v_pkey do update set v = excluded.v $$;
grant execute on all functions in schema t to authenticated, service_role, anon;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'a@example.com'), ('00000000-0000-0000-0000-0000000000b1', 'b@example.com');
insert into profiles (id) select id from auth.users on conflict do nothing;
insert into workspaces (id, name, owner_id) values ('10000000-0000-0000-0000-0000000000a1', 'A', '00000000-0000-0000-0000-0000000000a1'), ('10000000-0000-0000-0000-0000000000b1', 'B', '00000000-0000-0000-0000-0000000000b1');
insert into workspace_members (workspace_id, user_id, role) values ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner'), ('10000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1', 'owner') on conflict do nothing;
insert into storefronts (workspace_id, slug, display_name, headline) values ('10000000-0000-0000-0000-0000000000a1', 'va-a', 'Ana', 'VA');
\set ws '''10000000-0000-0000-0000-0000000000a1'''
\set as_a 'set local role authenticated; select set_config(''request.jwt.claim.sub'', ''00000000-0000-0000-0000-0000000000a1'', true) \\g /dev/null'
\set as_b 'set local role authenticated; select set_config(''request.jwt.claim.sub'', ''00000000-0000-0000-0000-0000000000b1'', true) \\g /dev/null'
\set as_server 'reset role; select set_config(''request.jwt.claim.sub'', '''', true) \\g /dev/null'

-- Free
:as_a
select t.refused('adding a lead on Free', format('insert into leads (workspace_id, email, source) values (%L, ''x@y.co'', ''manual'')', :ws));
select t.refused('a direct contract insert', format('insert into contracts (workspace_id, title) values (%L, ''x'')', :ws));
select t.put('free_c', save_contract(:ws, null, '{"title":"T","body":"Text","signer_name":"C One","signer_email":"c@one.co"}')::text);
select t.refused('a second contract on Free', format('select save_contract(%L, null, %L)', :ws, '{"title":"T","body":"Text","signer_name":"C One","signer_email":"c@one.co"}'));
select t.refused('an own template on Free', format('insert into document_templates (workspace_id, kind, name, body_markdown) values (%L, ''custom'', ''x'', ''y'')', :ws));
select void_contract(t.get('free_c')::uuid);
select t.ok(save_contract(:ws, null, '{"title":"T","body":"Text","signer_name":"C One","signer_email":"c@one.co"}') is not null, 'a cancelled contract makes room for a new one');
:as_server
update workspaces set plan_tier = 'growth' where id = :ws;
select open_usage_period(:ws, 'growth', now() - interval '3 days', now() + interval '27 days') \g /dev/null

-- Leads
:as_a
select t.ok(import_leads(:ws, '[{"email":"L1@x.co","first_name":"Lee"},{"email":"l1@x.co"},{"email":"bad"},{"email":"l2@x.co","first_name":"Kim","company_name":"Kim Co"}]') = 2, 'import skips doubles and bad emails');
select t.ok(import_leads(:ws, '[{"email":"l1@x.co"}]') = 0, 'a second import adds nobody twice');
:as_b
select t.ok((select count(*) = 0 from leads), 'another workspace sees no leads');
select t.refused('importing into another workspace', format('select import_leads(%L, ''[{"email":"z@z.co"}]'')', :ws));
:as_server

-- Outreach
select t.put('mb', connect_mailbox(:ws, 'ana@gmail.com', 'Ana', 'enc')::text);
:as_a
select t.refused('reading the Gmail key', 'select * from mailbox_secrets');
select t.refused('connecting a mailbox directly', format('insert into mailboxes (workspace_id, provider, email_address) values (%L, ''google'', ''q@q.co'')', :ws));
select t.refused('claiming emails', 'select claim_outreach(1)');
with c as (insert into campaigns (workspace_id, name) values (:ws, 'C') returning id) select t.put('camp', id::text) from c;
select save_campaign(t.get('camp')::uuid, jsonb_build_object('name', 'C1', 'mailbox_id', t.get('mb'), 'timezone', 'UTC', 'send_days', '[0,1,2,3,4,5,6]'::jsonb, 'from', 0, 'to', 1440, 'daily_cap', 40,
  'steps', '[{"subject":"Hi","body":"One"},{"subject":"","body":"Two","delay_days":2}]'::jsonb));
select t.refused('starting without a business address', format('update campaigns set status = ''active'' where id = %L', t.get('camp')));
update workspaces set business_address = '1 Main St' where id = :ws;
update campaigns set status = 'active' where id = t.get('camp')::uuid;
select t.refused('changing a running campaign', format('select save_campaign(%L, ''{}'')', t.get('camp')));
select t.ok(enroll_leads(t.get('camp')::uuid, array(select id from leads)) = 2, 'people are added to the campaign');
:as_server
select t.put('m1', (select x::text from claim_outreach(8) x));
select t.ok(t.get('m1')::jsonb->>'body' = 'One' and t.get('m1')::jsonb->>'secret' = 'enc', 'one email per mailbox each run');
select finish_outreach((t.get('m1')::jsonb->>'message_id')::uuid, true, 'Hi', 'One', 'p1', 'th1');
select t.ok((select stage = 'contacted' from leads where email = t.get('m1')::jsonb->>'to'), 'the person is now contacted');
select t.put('m2', (select x::text from claim_outreach(8) x));
select t.ok(t.get('m2')::jsonb->>'to' <> t.get('m1')::jsonb->>'to', 'the next run takes the next person');
select t.ok((select count(*) = 0 from claim_outreach(8)), 'nobody gets a second email before the wait is over');
select finish_outreach((t.get('m2')::jsonb->>'message_id')::uuid, false, 'Hi', 'One', null, null);
select t.ok((select status = 'paused' from campaign_enrollments e join leads l on l.id = e.lead_id where l.email = t.get('m2')::jsonb->>'to'), 'a failed email pauses that person');
update campaign_enrollments set next_run_at = now() where status = 'active';
select t.put('m3', (select x::text from claim_outreach(8) x));
select t.ok(t.get('m3')::jsonb->>'body' = 'Two' and t.get('m3')::jsonb->>'thread' = 'th1' and t.get('m3')::jsonb->>'first_subject' = 'Hi', 'the follow-up goes in the same thread');
select finish_outreach((t.get('m3')::jsonb->>'message_id')::uuid, false, 'Re: Hi', 'Two', null, null, true);
select t.ok((select not is_active from mailboxes where id = t.get('mb')::uuid), 'a key Google refuses disconnects the Gmail account');
select t.ok((select count(*) = 0 from claim_outreach(8)), 'nothing is sent while it is disconnected');
select connect_mailbox(:ws, 'ana@gmail.com', 'Ana', 'enc2') \g /dev/null
select t.put('m4', (select x::text from claim_outreach(8) x));
select t.ok(t.get('m4')::jsonb->>'body' = 'Two' and t.get('m4')::jsonb->>'to' = t.get('m3')::jsonb->>'to' and t.get('m4')::jsonb->>'secret' = 'enc2', 'after connecting again the same email goes out');
select finish_outreach((t.get('m4')::jsonb->>'message_id')::uuid, true, 'Re: Hi', 'Two', 'p2', 'th1');
update campaign_enrollments set next_run_at = now(), status = 'active', current_step = 1;
select t.ok(unsubscribe_lead(t.get('m1')::jsonb->>'token'), 'unsubscribe works');
update leads set stage = 'replied' where email = t.get('m2')::jsonb->>'to';
select t.ok((select count(*) = 0 from claim_outreach(8)), 'no email after an unsubscribe or a reply');
select t.ok((select array_agg(status::text order by status::text) = '{replied,unsubscribed}' from campaign_enrollments), 'both are stopped');
:as_a
select t.ok(enroll_leads(t.get('camp')::uuid, array(select id from leads)) = 0, 'and cannot be added again');

-- Contracts
select t.put('lead', (select id::text from leads where email = 'l2@x.co'));
select t.put('c', save_contract(:ws, null, jsonb_build_object('title', 'SOW', 'body', 'The text', 'signer_name', 'Kim Lee', 'signer_email', 'kim@x.co', 'deposit_cents', 50000, 'lead_id', t.get('lead')))::text);
select t.put('sha', (select content_sha256 from contract_versions where contract_id = t.get('c')::uuid));
select t.refused('signing for the client as the VA', format('select sign_contract(''h'', ''K'', ''s'', '''', '''', '''', '''')'));
select t.refused('marking a contract signed directly', format('update contracts set status = ''signed'' where id = %L', t.get('c')));
:as_server
select t.refused('a stranger sending it', format('select sign_and_send_contract(%L, ''00000000-0000-0000-0000-0000000000b1'', ''Bob'', %L, ''h1'', ''c'', ''i'', ''ip'', ''ua'')', t.get('c'), t.get('sha')));
select t.refused('signing other text', format('select sign_and_send_contract(%L, ''00000000-0000-0000-0000-0000000000a1'', ''Ana Cruz'', ''nope'', ''h1'', ''c'', ''i'', ''ip'', ''ua'')', t.get('c')));
select sign_and_send_contract(t.get('c')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Ana Cruz', t.get('sha'), 'h1', 'c', 'i', 'ip', 'ua');
:as_a
select t.refused('editing after sending', format('select save_contract(%L, %L, ''{"title":"x","body":"y","signer_name":"z","signer_email":"q@q.co"}'')', :ws, t.get('c')));
select renew_contract_link(t.get('c')::uuid, 'h2');
:as_server
select t.ok(open_contract('h1', 'ip', 'ua') is null, 'the old link stops working');
select t.ok(open_contract('h2', 'ip', 'ua')->>'state' = 'viewed' and open_contract('h2', 'ip', 'ua')->>'payment_details' is null, 'the client can open the new one');
select sign_contract('h2', 'Kim Lee', t.get('sha'), 'c', 'i', 'ip2', 'ua');
select t.refused('signing twice', format('select sign_contract(''h2'', ''Kim Lee'', %L, '''', '''', '''', '''')', t.get('sha')));
select t.ok((select status = 'signed' and client_id is not null from contracts where id = t.get('c')::uuid) and (select count(*) = 1 from engagements), 'signed: a client and their work are ready');
select t.ok((select stage = 'closed_won' from leads where id = t.get('lead')::uuid), 'the lead is won');
select t.ok((select count(*) >= 8 and bool_and(prev_hash is not distinct from p) from (select prev_hash, lag(event_hash) over (order by id) p from contract_audit_events where contract_id = t.get('c')::uuid) x), 'the audit trail is one unbroken chain');
select t.refused('changing a signature', 'update signatures set legal_name = ''x''');
:as_a
select mark_deposit_paid(t.get('c')::uuid);
select t.ok((select deposit_paid_at is not null from contracts where id = t.get('c')::uuid), 'the deposit is marked received');

-- Invoices and portal
select t.put('cl', (select id::text from clients)), t.put('e', (select id::text from engagements));
update engagements set hourly_rate_cents = 2000;
insert into time_entries (workspace_id, engagement_id, worked_on, minutes, description) values (:ws, t.get('e')::uuid, current_date, 90, 'Inbox');
select t.put('i', create_invoice(t.get('cl')::uuid, jsonb_build_object('kind', 'hourly', 'currency', 'USD', 'engagement_id', t.get('e'), 'bill_hours', true, 'lines', '[{"description":"Setup","quantity":2,"unit_cents":1050}]'::jsonb))::text);
select t.ok((select total_cents = 5100 and number = 'INV-0001' from invoices), 'the invoice adds up');
select t.refused('billing the same hours twice', format('select create_invoice(%L, %L)', t.get('cl'), jsonb_build_object('kind', 'hourly', 'currency', 'USD', 'engagement_id', t.get('e'), 'bill_hours', true)));
select t.refused('deleting billed hours', 'delete from time_entries');
select set_invoice_status(t.get('i')::uuid, 'paid');
select t.ok((select status = 'paid' and amount_paid_cents = 5100 from invoices), 'the invoice is marked paid');
select set_portal_link(t.get('cl')::uuid, 'p1');
:as_b
select t.refused('a stranger invoicing', format('select create_invoice(%L, ''{}'')', t.get('cl')));
select t.refused('a stranger marking paid', format('select set_invoice_status(%L, ''void'')', t.get('i')));
select t.refused('a stranger opening a portal', 'select get_portal(''p1'')');
:as_server
select t.ok(get_portal('p1')->'invoices'->0->>'number' = 'INV-0001' and (get_portal('p1')->'work'->0->>'minutes_this_month')::int = 90, 'the portal shows hours and invoices');
:as_a
select set_invoice_status(t.get('i')::uuid, 'void');
select t.ok((select invoice_id is null from time_entries), 'a cancelled invoice frees its hours');
:as_server
update workspaces set plan_tier = 'free' where id = :ws;
select t.ok(get_portal('p1') is null, 'the portal closes with the plan');
select t.ok(open_contract('h2', 'ip', 'ua')->>'state' = 'signed', 'a signed contract stays readable');
rollback;
