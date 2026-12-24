-- 0009: leads, outreach from the VA's own Gmail, contracts with e-signature, clients, invoices and the client portal.
-- Safe to run more than once. Needs 0008.
--
-- Who may do what: a signed-in member calls the functions granted to "authenticated", and each checks membership. Anything a client or
-- a visitor starts (signing, the portal, unsubscribing) or the sending job runs is for the server (service_role) only.
begin;

insert into reserved_slugs (slug) values ('unsubscribe'), ('clients'), ('contracts'), ('leads'), ('outreach') on conflict do nothing;

alter table workspaces add column if not exists business_address text check (length(business_address) <= 300);
alter table workspaces add column if not exists payment_details  text check (length(payment_details) <= 2000);
grant update (business_address, payment_details) on workspaces to authenticated;

-- Supabase keeps pgcrypto in another schema, where digest() is not found from a function with a fixed search_path. sha256() is built in.
create or replace function sha256_hex(p text) returns text language sql immutable set search_path = pg_catalog as
$$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

create or replace function chain_contract_audit() returns trigger language plpgsql set search_path = public as $$
begin
  select event_hash into new.prev_hash from contract_audit_events where contract_id = new.contract_id order by id desc limit 1;
  new.event_hash := sha256_hex(coalesce(new.prev_hash, '') || new.contract_id::text || coalesce(new.signer_id::text, '') ||
      new.event::text || new.occurred_at::text || coalesce(new.ip_hash, '') || new.metadata::text);
  return new;
end $$;

create or replace function require_member(p_workspace uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_workspace is null or not is_workspace_member(p_workspace) then raise exception 'not found' using errcode = '42501'; end if;
end $$;

-- ── Leads ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
alter table leads add column if not exists opener text check (length(opener) <= 500);   -- {{icebreaker}} in emails to this person

-- The stage history is read-only for members, so the trigger that writes it needs its own rights (without them no member could add a lead).
alter function log_lead_stage() security definer set search_path = public;

-- On Free, people who book still arrive (the server adds them). Adding and importing people is for the paid plans.
create or replace function enforce_lead_plan() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (select plan_tier from workspaces where id = new.workspace_id) = 'free' then
    raise exception 'Adding leads needs a paid plan' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_lead_plan on leads;
create trigger trg_lead_plan before insert on leads for each row execute function enforce_lead_plan();

create or replace function import_leads(p_workspace uuid, p_rows jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  if jsonb_array_length(p_rows) > 1000 then raise exception 'Import up to 1,000 people at a time' using errcode = 'P0001'; end if;
  insert into leads (workspace_id, first_name, last_name, title, company_name, email, phone, linkedin_url, opener, source)
  select distinct on (lower(r->>'email')) p_workspace, nullif(r->>'first_name', ''), nullif(r->>'last_name', ''), nullif(r->>'title', ''),
         nullif(r->>'company_name', ''), lower(r->>'email')::citext, nullif(r->>'phone', ''), nullif(r->>'linkedin_url', ''),
         nullif(r->>'opener', ''), 'import'
    from jsonb_array_elements(p_rows) r
   where r->>'email' ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     and not exists (select 1 from leads l where l.workspace_id = p_workspace and l.email = (r->>'email')::citext);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function import_leads from public, anon;
grant execute on function import_leads to authenticated;

-- A reply, a booking or a closed deal stops the emails to that person. So does an unsubscribe.
create or replace function stop_emails_on_stage() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update campaign_enrollments set status = 'replied', next_run_at = null where lead_id = new.id and status in ('active', 'paused');
  return new;
end $$;
drop trigger if exists trg_stop_emails_on_stage on leads;
create trigger trg_stop_emails_on_stage after update of stage on leads
  for each row when (new.stage not in ('new', 'contacted') and new.stage is distinct from old.stage) execute function stop_emails_on_stage();

create or replace function stop_emails_on_suppression() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update campaign_enrollments e set status = 'unsubscribed', next_run_at = null from leads l
   where l.id = e.lead_id and l.email = new.email and e.status in ('active', 'paused')
     and (new.workspace_id is null or e.workspace_id = new.workspace_id);
  return new;
end $$;
drop trigger if exists trg_stop_emails_on_suppression on suppressions;
create trigger trg_stop_emails_on_suppression after insert on suppressions for each row execute function stop_emails_on_suppression();

-- ── Outreach ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- The encrypted Gmail key. Only the server can read it.
create table if not exists mailbox_secrets (
  mailbox_id uuid primary key references mailboxes(id) on delete cascade,
  secret     text not null
);
alter table mailbox_secrets enable row level security;
revoke all on mailbox_secrets from public, anon, authenticated;
grant select, insert, update, delete on mailbox_secrets to service_role;
revoke insert, update, delete on mailboxes from authenticated;
revoke insert, update, delete on messages from authenticated;   -- the record of what was sent is the server's to write

create or replace function connect_mailbox(p_workspace uuid, p_email text, p_name text, p_secret text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into mailboxes (workspace_id, provider, email_address, display_name) values (p_workspace, 'google', lower(p_email), p_name)
  on conflict (workspace_id, email_address) do update set is_active = true, display_name = excluded.display_name returning id into v;
  insert into mailbox_secrets values (v, p_secret) on conflict (mailbox_id) do update set secret = excluded.secret;
  return v;
end $$;

create or replace function disconnect_mailbox(p_mailbox uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_member((select workspace_id from mailboxes where id = p_mailbox));
  update mailboxes set is_active = false where id = p_mailbox;
  delete from mailbox_secrets where mailbox_id = p_mailbox;
end $$;

-- p: {name, mailbox_id, timezone, send_days:[1..5], from, to (minutes), daily_cap, steps:[{subject, body, delay_days}]}
create or replace function save_campaign(p_campaign uuid, p jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare c campaigns; s jsonb; i int := 0;
begin
  select * into c from campaigns where id = p_campaign for update;
  if not found then raise exception 'not found' using errcode = '42501'; end if;
  if c.status = 'active' then raise exception 'Pause the campaign before you change it' using errcode = 'P0001'; end if;
  update campaigns set name = p->>'name', mailbox_id = nullif(p->>'mailbox_id', '')::uuid, timezone = p->>'timezone',
         send_days = array(select x::smallint from jsonb_array_elements_text(p->'send_days') x),
         send_window = int4range((p->>'from')::int, (p->>'to')::int), daily_cap = (p->>'daily_cap')::int
   where id = p_campaign;
  for s in select * from jsonb_array_elements(p->'steps') loop
    i := i + 1;
    insert into campaign_steps (workspace_id, campaign_id, position, channel, delay_days, subject_template, body_template, ai_personalize)
    values (c.workspace_id, c.id, i, 'email', case when i = 1 then 0 else greatest((s->>'delay_days')::int, 1) end, nullif(trim(s->>'subject'), ''), s->>'body', false)
    on conflict (campaign_id, position) do update set delay_days = excluded.delay_days, subject_template = excluded.subject_template,
      body_template = excluded.body_template, ai_personalize = false;
  end loop;
  delete from campaign_steps where campaign_id = c.id and position > i;
end $$;
revoke execute on function save_campaign from public, anon;
grant execute on function save_campaign to authenticated;

-- What the law and Gmail need before anything is sent.
create or replace function check_campaign_ready() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from timezone_names() t where t = new.timezone) then raise exception 'Choose a time zone' using errcode = 'P0001'; end if;
  if new.status <> 'active' then return new; end if;
  if not exists (select 1 from mailboxes m where m.id = new.mailbox_id and m.workspace_id = new.workspace_id and m.is_active) then
    raise exception 'Connect a Gmail account and choose it for this campaign' using errcode = 'P0001'; end if;
  if coalesce(trim((select business_address from workspaces where id = new.workspace_id)), '') = '' then
    raise exception 'Add your business address in Settings. The law asks for one in every outreach email' using errcode = 'P0001'; end if;
  if not exists (select 1 from campaign_steps where campaign_id = new.id and position = 1 and subject_template is not null) then
    raise exception 'The first email needs a subject' using errcode = 'P0001'; end if;
  if exists (select 1 from campaign_steps where campaign_id = new.id and (channel <> 'email' or trim(body_template) = '')) then
    raise exception 'Every email needs a message' using errcode = 'P0001'; end if;
  return new;
end $$;
create or replace function timezone_names() returns setof text language sql stable set search_path = pg_catalog as $$ select name from pg_timezone_names $$;
drop trigger if exists trg_campaign_ready on campaigns;
create trigger trg_campaign_ready before update on campaigns for each row execute function check_campaign_ready();

create or replace function enroll_leads(p_campaign uuid, p_leads uuid[]) returns int
language plpgsql security invoker set search_path = public as $$
declare n int; ws uuid;
begin
  select workspace_id into ws from campaigns where id = p_campaign;
  if ws is null then raise exception 'not found' using errcode = '42501'; end if;
  insert into campaign_enrollments (workspace_id, campaign_id, lead_id, next_run_at)
  select ws, p_campaign, l.id, now() from leads l
   where l.workspace_id = ws and l.id = any (p_leads) and l.email is not null and l.stage in ('new', 'contacted')
     and not exists (select 1 from suppressions s where s.email = l.email and s.workspace_id = ws)
  on conflict (campaign_id, lead_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function enroll_leads from public, anon;
grant execute on function enroll_leads to authenticated;

-- Takes at most one due email per mailbox, so a mailbox sends one email each time the job runs. The place in the sequence moves on
-- BEFORE sending: if the job stops halfway an email may be missed, but nobody ever gets the same email twice.
create or replace function claim_outreach(p_limit int default 8) returns setof jsonb
language plpgsql security definer set search_path = public as $$
declare m record; r record; s campaign_steps; nxt campaign_steps; v_msg uuid; n int := 0; v_day timestamptz;
begin
  for m in
    select mb.* from mailboxes mb join workspaces w on w.id = mb.workspace_id
     where mb.is_active and mb.provider = 'google' and w.plan_tier <> 'free' and w.subscription_status in ('active', 'trialing', 'past_due')
       and exists (select 1 from campaigns c join campaign_enrollments e on e.campaign_id = c.id
                    where c.mailbox_id = mb.id and c.status = 'active' and e.status = 'active' and e.next_run_at <= now()
                      and extract(dow from now() at time zone c.timezone)::smallint = any (c.send_days)
                      and c.send_window @> (extract(hour from now() at time zone c.timezone) * 60 + extract(minute from now() at time zone c.timezone))::int)
     order by random() for update of mb skip locked
  loop
    exit when n >= p_limit;
    select count(*) as today into r from messages where mailbox_id = m.id and direction = 'outbound' and status <> 'failed' and created_at > now() - interval '24 hours';
    continue when r.today >= least(m.daily_send_limit, 50);

    select e.id as enrollment, e.current_step, c.id as campaign, c.workspace_id, c.storefront_id, l.id as lead, l.email, l.first_name, l.last_name,
           l.company_name, l.title, l.opener, l.tracking_token
      into r
      from campaign_enrollments e join campaigns c on c.id = e.campaign_id join leads l on l.id = e.lead_id
     where c.mailbox_id = m.id and c.status = 'active' and e.status = 'active' and e.next_run_at <= now()
       and l.email is not null and l.stage in ('new', 'contacted')
       and not exists (select 1 from suppressions x where x.email = l.email and (x.workspace_id is null or x.workspace_id = c.workspace_id))
       and extract(dow from now() at time zone c.timezone)::smallint = any (c.send_days)
       and c.send_window @> (extract(hour from now() at time zone c.timezone) * 60 + extract(minute from now() at time zone c.timezone))::int
       and (select count(*) from messages g join campaign_enrollments ge on ge.id = g.enrollment_id
             where ge.campaign_id = c.id and g.status <> 'failed' and g.created_at > now() - interval '24 hours') < c.daily_cap
     order by e.next_run_at limit 1 for update of e skip locked;
    continue when not found;

    select * into s from campaign_steps where campaign_id = r.campaign and position > r.current_step order by position limit 1;
    if not found then update campaign_enrollments set status = 'completed', next_run_at = null where id = r.enrollment; continue; end if;
    continue when not meter_usage(r.workspace_id, 'email');   -- this month's emails are used up

    insert into messages (workspace_id, lead_id, enrollment_id, step_id, mailbox_id, direction, from_address, to_address, status)
    values (r.workspace_id, r.lead, r.enrollment, s.id, m.id, 'outbound', m.email_address, r.email, 'queued') returning id into v_msg;
    select * into nxt from campaign_steps where campaign_id = r.campaign and position > s.position order by position limit 1;
    if found then update campaign_enrollments set current_step = s.position, next_run_at = now() + make_interval(days => greatest(nxt.delay_days, 1)) where id = r.enrollment;
    else update campaign_enrollments set current_step = s.position, status = 'completed', next_run_at = null where id = r.enrollment; end if;

    n := n + 1;
    return next jsonb_build_object('message_id', v_msg, 'mailbox_id', m.id, 'from', m.email_address, 'from_name', m.display_name,
      'secret', (select secret from mailbox_secrets where mailbox_id = m.id), 'to', r.email, 'first_name', r.first_name, 'last_name', r.last_name,
      'company', r.company_name, 'title', r.title, 'opener', r.opener, 'token', r.tracking_token, 'subject', s.subject_template, 'body', s.body_template,
      'first_subject', (select subject from messages where enrollment_id = r.enrollment and status = 'sent' order by created_at limit 1),
      'thread', (select thread_key from messages where enrollment_id = r.enrollment and thread_key is not null order by created_at limit 1),
      'address', (select business_address from workspaces where id = r.workspace_id),
      'slug', (select sf.slug from storefronts sf where sf.workspace_id = r.workspace_id order by (sf.id = r.storefront_id) desc nulls last, sf.created_at limit 1),
      'my_name', (select sf.display_name from storefronts sf where sf.workspace_id = r.workspace_id order by (sf.id = r.storefront_id) desc nulls last, sf.created_at limit 1));
  end loop;
end $$;

create or replace function finish_outreach(p_message uuid, p_sent boolean, p_subject text, p_body text, p_provider_id text, p_thread text, p_disconnect boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare g messages;
begin
  update messages set status = (case when p_sent then 'sent' else 'failed' end)::message_status, sent_at = case when p_sent then now() end,
         subject = p_subject, body_text = p_body, provider_message_id = p_provider_id, thread_key = p_thread
   where id = p_message and status = 'queued' returning * into g;
  if not found then return; end if;
  if p_disconnect then   -- Google refused the key, so this email certainly did not go out: it is sent after the VA connects again
    update mailboxes set is_active = false where id = g.mailbox_id;
    update campaign_enrollments e set status = 'active', next_run_at = now(), current_step = s.position - 1
      from campaign_steps s where e.id = g.enrollment_id and s.id = g.step_id and e.status in ('active', 'completed');
  elsif p_sent then
    update leads set stage = case when stage = 'new' then 'contacted' else stage end, last_activity_at = now() where id = g.lead_id;
  else   -- not sent for certain: stop here, so the VA can decide
    update campaign_enrollments set status = 'paused' where id = g.enrollment_id and status in ('active', 'completed');
  end if;
end $$;

create or replace function unsubscribe_info(p_token text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from storefronts s where s.workspace_id = l.workspace_id order by created_at limit 1), w.name)
    from leads l join workspaces w on w.id = l.workspace_id where l.tracking_token = p_token and l.email is not null;
$$;
create or replace function unsubscribe_lead(p_token text) returns boolean language plpgsql security definer set search_path = public as $$
declare l leads;
begin
  select * into l from leads where tracking_token = p_token and email is not null;
  if not found then return false; end if;
  insert into suppressions (workspace_id, email, reason) values (l.workspace_id, l.email, 'unsubscribe') on conflict do nothing;
  return true;
end $$;

-- ── Contracts and e-signature ───────────────────────────────────────────────────────────────────────────────────────────────
-- Only the functions below may write a contract, so its text, status and signatures always agree.
revoke insert, update, delete on contracts, contract_signers from authenticated;
grant update (archived_at) on contracts to authenticated;

create or replace function log_contract(p_contract uuid, p_event contract_event, p_signer uuid default null, p_ip text default null, p_ua text default null, p_meta jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from contracts where id = p_contract for update;   -- one at a time, so the chain of hashes has no forks
  insert into contract_audit_events (workspace_id, contract_id, signer_id, event, ip_hash, user_agent, metadata)
  select workspace_id, id, p_signer, p_event, p_ip, left(p_ua, 400), p_meta from contracts where id = p_contract;
end $$;

-- p: {title, body, signer_name, signer_email, deposit_cents, currency, lead_id, service_package_id}. A null contract makes a new one.
create or replace function save_contract(p_workspace uuid, p_contract uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare c contracts; v uuid; ver int; body text := p->>'body';
begin
  perform require_member(p_workspace);
  if coalesce(trim(p->>'title'), '') = '' or coalesce(trim(body), '') = '' or length(body) > 60000 then raise exception 'Add a title and the text of the contract' using errcode = 'P0001'; end if;
  if p->>'signer_email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or coalesce(trim(p->>'signer_name'), '') = '' then raise exception 'Add the client''s name and email' using errcode = 'P0001'; end if;
  if p_contract is null then
    insert into contracts (workspace_id, title) values (p_workspace, p->>'title') returning * into c;
    perform log_contract(c.id, 'created');
  else
    select * into c from contracts where id = p_contract and workspace_id = p_workspace for update;
    if not found then raise exception 'not found' using errcode = '42501'; end if;
    if c.status <> 'draft' then raise exception 'A contract that was sent cannot be changed. Cancel it and make a new one' using errcode = 'P0001'; end if;
  end if;
  update contracts set title = p->>'title', deposit_amount_cents = greatest(coalesce((p->>'deposit_cents')::int, 0), 0),
         currency = upper(coalesce(nullif(p->>'currency', ''), 'USD')), lead_id = nullif(p->>'lead_id', '')::uuid,
         service_package_id = nullif(p->>'service_package_id', '')::uuid,
         storefront_id = (select id from storefronts where workspace_id = p_workspace order by created_at limit 1)
   where id = c.id;
  if not exists (select 1 from contract_versions x where x.id = c.current_version_id and x.body_markdown = body) then
    select coalesce(max(version), 0) + 1 into ver from contract_versions where contract_id = c.id;
    -- rendered_html stays empty: the pages render the text themselves, so nobody can slip HTML into what a client signs
    insert into contract_versions (workspace_id, contract_id, version, body_markdown, rendered_html, content_sha256, created_by)
    values (p_workspace, c.id, ver, body, '', sha256_hex(body), auth.uid()) returning id into v;
    update contracts set current_version_id = v where id = c.id;
    perform log_contract(c.id, 'version_created', null, null, null, jsonb_build_object('version', ver, 'sha256', sha256_hex(body)));
  end if;
  delete from contract_signers where contract_id = c.id and role = 'client';
  insert into contract_signers (workspace_id, contract_id, role, name, email, signing_order) values (p_workspace, c.id, 'client', trim(p->>'signer_name'), lower(trim(p->>'signer_email')), 2);
  return c.id;
end $$;
revoke execute on function save_contract from public, anon;
grant execute on function save_contract to authenticated;

create or replace function add_signature(p_contract contracts, p_signer uuid, p_name text, p_sha text, p_consent text, p_intent text, p_ip text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
declare v contract_versions;
begin
  select * into v from contract_versions where id = p_contract.current_version_id;
  if v.content_sha256 <> p_sha or sha256_hex(v.body_markdown) <> p_sha then raise exception 'The document changed. Open the link again' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Type your full legal name' using errcode = 'P0001'; end if;
  perform log_contract(p_contract.id, 'consent_given', p_signer, p_ip, p_ua);
  insert into signatures (workspace_id, contract_id, contract_version_id, signer_id, legal_name, method, typed_signature, esign_consent_text, esign_consent_at,
                          intent_statement, document_sha256_at_signing, ip_hash, user_agent)
  values (p_contract.workspace_id, p_contract.id, v.id, p_signer, trim(p_name), 'typed', trim(p_name), p_consent, now(), p_intent, p_sha, p_ip, left(p_ua, 400));
  update contract_signers set status = 'signed', signed_at = now() where id = p_signer;
  perform log_contract(p_contract.id, 'signed', p_signer, p_ip, p_ua, jsonb_build_object('sha256', p_sha));
end $$;

-- The VA signs, and the client's private link starts to work for 30 days. The server has checked that p_user is a member.
create or replace function sign_and_send_contract(p_contract uuid, p_user uuid, p_name text, p_sha text, p_token_hash text, p_consent text, p_intent text, p_ip text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
declare c contracts; me uuid; mail citext;
begin
  select * into c from contracts where id = p_contract for update;
  if not exists (select 1 from workspace_members where workspace_id = c.workspace_id and user_id = p_user) then raise exception 'not found' using errcode = '42501'; end if;
  if c.status <> 'draft' then raise exception 'This contract was already sent' using errcode = 'P0001'; end if;
  select email into mail from auth.users where id = p_user;
  if exists (select 1 from contract_signers where contract_id = c.id and role = 'client' and email = mail) then raise exception 'The client''s email is your own. Use theirs' using errcode = 'P0001'; end if;
  insert into contract_signers (workspace_id, contract_id, role, name, email, signing_order) values (c.workspace_id, c.id, 'provider', trim(p_name), mail, 1) returning id into me;
  perform add_signature(c, me, p_name, p_sha, p_consent, p_intent, p_ip, p_ua);
  update contract_signers set access_token_hash = p_token_hash, token_expires_at = now() + interval '30 days' where contract_id = c.id and role = 'client';
  update contracts set status = 'sent', sent_at = now(), expires_at = now() + interval '30 days' where id = c.id;
  if c.lead_id is not null then update leads set stage = 'proposal_sent', last_activity_at = now() where id = c.lead_id and stage not in ('closed_won', 'closed_lost'); end if;
  perform log_contract(c.id, 'sent', null, p_ip, p_ua);
end $$;

-- A new private link. The old one stops working.
create or replace function renew_contract_link(p_contract uuid, p_token_hash text) returns void language plpgsql security definer set search_path = public as $$
declare c contracts;
begin
  select * into c from contracts where id = p_contract for update;
  perform require_member(c.workspace_id);
  if c.status not in ('sent', 'viewed', 'signed') then raise exception 'This contract has no link' using errcode = 'P0001'; end if;
  update contract_signers set access_token_hash = p_token_hash, token_expires_at = now() + interval '30 days' where contract_id = c.id and role = 'client';
  if c.status <> 'signed' then update contracts set expires_at = now() + interval '30 days' where id = c.id; end if;
end $$;

create or replace function void_contract(p_contract uuid) returns void language plpgsql security definer set search_path = public as $$
declare c contracts;
begin
  select * into c from contracts where id = p_contract for update;
  perform require_member(c.workspace_id);
  if c.status not in ('draft', 'sent', 'viewed') then raise exception 'Only a contract that is not signed yet can be cancelled' using errcode = 'P0001'; end if;
  update contracts set status = 'voided' where id = c.id;
  perform log_contract(c.id, 'voided');
end $$;

create or replace function mark_deposit_paid(p_contract uuid) returns void language plpgsql security definer set search_path = public as $$
declare c contracts;
begin
  select * into c from contracts where id = p_contract for update;
  perform require_member(c.workspace_id);
  if c.status <> 'signed' or c.deposit_amount_cents = 0 or c.deposit_paid_at is not null then return; end if;
  update contracts set deposit_paid_at = now() where id = c.id;
  perform log_contract(c.id, 'deposit_paid', null, null, null, '{"recorded_by":"provider"}');
end $$;

create or replace function open_contract(p_token_hash text, p_ip text, p_ua text) returns jsonb language plpgsql security definer set search_path = public as $$
declare s contract_signers; c contracts;
begin
  select * into s from contract_signers where access_token_hash = p_token_hash;
  if not found then return null; end if;
  select * into c from contracts where id = s.contract_id for update;
  if c.status in ('sent', 'viewed') and s.token_expires_at < now() then return jsonb_build_object('state', 'expired'); end if;
  if c.status = 'sent' then
    update contracts set status = 'viewed' where id = c.id; c.status := 'viewed';
    update contract_signers set status = 'viewed', viewed_at = now() where id = s.id;
    perform log_contract(c.id, 'viewed', s.id, p_ip, p_ua);
  end if;
  if c.status not in ('viewed', 'signed') then return jsonb_build_object('state', c.status); end if;
  return (select jsonb_build_object('state', c.status, 'title', c.title, 'body', v.body_markdown, 'sha256', v.content_sha256, 'signer_name', s.name, 'signer_email', s.email,
      'deposit_cents', c.deposit_amount_cents, 'currency', c.currency, 'deposit_paid', c.deposit_paid_at is not null, 'completed_at', c.completed_at,
      'provider', coalesce((select display_name from storefronts where id = c.storefront_id), w.name), 'accent', (select accent_color from storefronts where id = c.storefront_id),
      'payment_details', case when c.status = 'signed' then w.payment_details end, 'signatures', contract_signatures(c.id))
    from contract_versions v, workspaces w where v.id = c.current_version_id and w.id = c.workspace_id);
end $$;

create or replace function contract_signatures(p_contract uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', s.role, 'legal_name', g.legal_name, 'email', s.email, 'signed_at', g.signed_at, 'sha256', g.document_sha256_at_signing) order by g.signed_at), '[]')
    from signatures g join contract_signers s on s.id = g.signer_id where g.contract_id = p_contract;
$$;

create or replace function sign_contract(p_token_hash text, p_name text, p_sha text, p_consent text, p_intent text, p_ip text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
declare s contract_signers; c contracts; cl uuid;
begin
  select * into s from contract_signers where access_token_hash = p_token_hash;
  if not found then raise exception 'This link does not work' using errcode = 'P0001'; end if;
  select * into c from contracts where id = s.contract_id for update;
  if c.status not in ('sent', 'viewed') or s.token_expires_at < now() then raise exception 'This contract can no longer be signed' using errcode = 'P0001'; end if;
  perform add_signature(c, s.id, p_name, p_sha, p_consent, p_intent, p_ip, p_ua);
  insert into clients (workspace_id, storefront_id, lead_id, company_name, primary_contact_name, primary_email)
  values (c.workspace_id, c.storefront_id, c.lead_id, (select company_name from leads where id = c.lead_id), s.name, s.email)
  on conflict (workspace_id, primary_email) do update set lead_id = coalesce(clients.lead_id, excluded.lead_id) returning id into cl;
  update contracts set status = 'signed', completed_at = now(), client_id = cl where id = c.id;
  insert into engagements (workspace_id, client_id, contract_id, service_package_id, retainer_hours_per_month, hourly_rate_cents, starts_on)
  select c.workspace_id, cl, c.id, c.service_package_id, p.hours_per_month, case when p.billing = 'hourly' then p.price_cents end, current_date
    from (select 1) x left join service_packages p on p.id = c.service_package_id;
  if c.lead_id is not null then update leads set stage = 'closed_won', last_activity_at = now() where id = c.lead_id; end if;
  perform log_contract(c.id, 'completed');
end $$;

create or replace function decline_contract(p_token_hash text, p_ip text, p_ua text) returns void language plpgsql security definer set search_path = public as $$
declare s contract_signers; c contracts;
begin
  select * into s from contract_signers where access_token_hash = p_token_hash;
  if not found then return; end if;
  select * into c from contracts where id = s.contract_id for update;
  if c.status not in ('sent', 'viewed') or s.token_expires_at < now() then return; end if;
  update contracts set status = 'declined' where id = c.id;
  update contract_signers set status = 'declined' where id = s.id;
  perform log_contract(c.id, 'declined', s.id, p_ip, p_ua);
end $$;

-- The VA's own templates are for plans that include them.
create or replace function enforce_template_plan() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not (select p.custom_sow_templates from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id) then
    raise exception 'Your own templates are part of the Agency plan' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_template_plan on document_templates;
create trigger trg_template_plan before insert or update on document_templates for each row execute function enforce_template_plan();

insert into document_templates (kind, name, body_markdown, is_default)
select 'sow', 'Statement of work', $t$# Statement of work

This agreement is between **{{provider_name}}** ("Provider") and **{{client_name}}** ("Client"). It starts on {{date}}.

## 1. Services
Provider will give the following services:

{{services}}

## 2. Fees
Client will pay {{price}}. A deposit of {{deposit}} is due when both parties have signed.

## 3. Time and availability
Provider works as an independent contractor and chooses when and where the work is done, within the deadlines the parties agree on in writing.

## 4. Confidential information
Each party keeps the other's non-public information private, and uses it only for this work.

## 5. Ownership
Work made for Client belongs to Client once it is paid for in full.

## 6. Ending this agreement
Either party may end this agreement with 14 days' written notice. Client pays for work done up to the last day.

## 7. Whole agreement
This document is the whole agreement. Changes must be in writing and agreed by both parties.$t$, true
where not exists (select 1 from document_templates where workspace_id is null and name = 'Statement of work');
insert into document_templates (kind, name, body_markdown)
select 'nda', 'Confidentiality agreement', $t$# Confidentiality agreement

This agreement is between **{{provider_name}}** and **{{client_name}}**. It starts on {{date}}.

## 1. What is confidential
Business, customer and account information that one party shares with the other and that is not public.

## 2. What each party promises
To keep that information private, to use it only for the work the parties do together, and to share it with nobody else without written permission.

## 3. What is not covered
Information that is public, that the receiving party already had, or that the law requires it to share.

## 4. How long it lasts
Two years after the parties stop working together. Each party then deletes or returns the information if asked.$t$
where not exists (select 1 from document_templates where workspace_id is null and name = 'Confidentiality agreement');

-- ── Clients, invoices and the portal ────────────────────────────────────────────────────────────────────────────────────────
alter table clients add column if not exists portal_token_hash text unique;
revoke insert, update on clients from authenticated;
grant insert (workspace_id, storefront_id, lead_id, company_name, primary_contact_name, primary_email), update (company_name, primary_contact_name, primary_email) on clients to authenticated;
alter table invoices alter column connect_account_id drop not null;   -- paid straight to the VA, not through Stripe
alter table invoices alter column application_fee_bps set default 0;
alter table invoices add column if not exists note text;

-- p: {kind, currency, due_date, note, engagement_id, bill_hours, lines:[{description, quantity, unit_cents}]}
create or replace function create_invoice(p_client uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cl clients; e engagements; inv uuid; l jsonb; mins int; total bigint := 0; n int;
begin
  select * into cl from clients where id = p_client;
  perform require_member(cl.workspace_id);
  perform 1 from workspaces where id = cl.workspace_id for update;   -- numbers follow each other
  if (select plan_tier from workspaces where id = cl.workspace_id) = 'free' then raise exception 'Invoices need a paid plan' using errcode = 'P0001'; end if;
  select count(*) + 1 into n from invoices where workspace_id = cl.workspace_id;
  if nullif(p->>'engagement_id', '') is not null then
    select * into e from engagements where id = (p->>'engagement_id')::uuid and client_id = cl.id;
    if not found then raise exception 'not found' using errcode = '42501'; end if;
  end if;
  insert into invoices (workspace_id, client_id, engagement_id, number, kind, status, currency, due_date, note)
  values (cl.workspace_id, cl.id, e.id, 'INV-' || lpad(n::text, 4, '0'), (p->>'kind')::invoice_kind, 'open', upper(p->>'currency'), nullif(p->>'due_date', '')::date, nullif(p->>'note', ''))
  returning id into inv;
  for l in select * from jsonb_array_elements(coalesce(p->'lines', '[]')) loop
    if (l->>'quantity')::numeric <= 0 or (l->>'unit_cents')::int < 0 then raise exception 'Check the amounts' using errcode = 'P0001'; end if;
    insert into invoice_line_items (workspace_id, invoice_id, description, quantity, unit_amount_cents, amount_cents)
    values (cl.workspace_id, inv, l->>'description', (l->>'quantity')::numeric, (l->>'unit_cents')::int, round((l->>'quantity')::numeric * (l->>'unit_cents')::int));
  end loop;
  if (p->>'bill_hours')::boolean and e.id is not null then
    if coalesce(e.hourly_rate_cents, 0) = 0 then raise exception 'Set an hourly rate for this work first' using errcode = 'P0001'; end if;
    with t as (update time_entries set invoice_id = inv where engagement_id = e.id and billable and invoice_id is null returning minutes) select sum(minutes) into mins from t;
    if coalesce(mins, 0) = 0 then raise exception 'There are no hours to bill' using errcode = 'P0001'; end if;
    insert into invoice_line_items (workspace_id, invoice_id, description, quantity, unit_amount_cents, amount_cents)
    values (cl.workspace_id, inv, 'Hours worked', round(mins / 60.0, 2), e.hourly_rate_cents, round(mins * e.hourly_rate_cents / 60.0));
  end if;
  select coalesce(sum(amount_cents), 0) into total from invoice_line_items where invoice_id = inv;
  if total <= 0 then raise exception 'Add at least one line with an amount' using errcode = 'P0001'; end if;
  update invoices set subtotal_cents = total, total_cents = total where id = inv;
  return inv;
end $$;

create or replace function set_invoice_status(p_invoice uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare i invoices;
begin
  select * into i from invoices where id = p_invoice for update;
  perform require_member(i.workspace_id);
  if i.status = 'void' or p_status not in ('open', 'paid', 'void') then raise exception 'This invoice was cancelled' using errcode = 'P0001'; end if;
  update invoices set status = p_status::invoice_status, paid_at = case when p_status = 'paid' then now() end,
         amount_paid_cents = case when p_status = 'paid' then total_cents else 0 end where id = i.id;
  if p_status = 'void' then update time_entries set invoice_id = null where invoice_id = i.id; end if;
end $$;

-- Hours that are on an invoice stay as they are, or the invoice would no longer add up.
create or replace function keep_billed_time() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or old.invoice_id is null or current_user <> 'authenticated' then return case when tg_op = 'DELETE' then old else new end; end if;
  raise exception 'These hours are on an invoice' using errcode = 'P0001';
end $$;
drop trigger if exists trg_keep_billed_time on time_entries;
create trigger trg_keep_billed_time before update or delete on time_entries for each row execute function keep_billed_time();

create or replace function set_portal_link(p_client uuid, p_token_hash text) returns void language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  select workspace_id into ws from clients where id = p_client;
  perform require_member(ws);
  if p_token_hash is not null and not (select p.client_portal from workspaces w join plans p on p.tier = w.plan_tier where w.id = ws) then
    raise exception 'The client portal is part of the Growth and Agency plans' using errcode = 'P0001'; end if;
  update clients set portal_token_hash = p_token_hash, portal_enabled = p_token_hash is not null where id = p_client;
end $$;

create or replace function get_portal(p_token_hash text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('client', coalesce(c.company_name, c.primary_contact_name), 'provider', coalesce(sf.display_name, w.name), 'accent', sf.accent_color,
    'white_label', p.white_label_portal, 'payment_details', w.payment_details,
    'work', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', coalesce(sp.name, 'Our work together'), 'status', e.status, 'hours', e.retainer_hours_per_month,
        'minutes_this_month', (select coalesce(sum(minutes), 0) from time_entries t where t.engagement_id = e.id and t.worked_on >= date_trunc('month', current_date)),
        'time', coalesce((select jsonb_agg(jsonb_build_object('day', t.worked_on, 'minutes', t.minutes, 'what', t.description) order by t.worked_on desc, t.created_at desc)
                            from (select * from time_entries where engagement_id = e.id order by worked_on desc, created_at desc limit 50) t), '[]'),
        'tasks', coalesce((select jsonb_agg(jsonb_build_object('title', d.title, 'status', d.status, 'due', d.due_on, 'url', d.link_url) order by d.created_at desc)
                            from deliverables d where d.engagement_id = e.id and d.visible_to_client), '[]'),
        'links', coalesce((select jsonb_agg(jsonb_build_object('label', k.label, 'url', k.url) order by k.created_at) from shared_links k where k.engagement_id = e.id), '[]'))
        order by e.created_at desc) from engagements e left join service_packages sp on sp.id = e.service_package_id where e.client_id = c.id), '[]'),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('number', i.number, 'status', i.status, 'total', i.total_cents, 'currency', i.currency, 'due', i.due_date, 'note', i.note,
        'lines', (select jsonb_agg(jsonb_build_object('what', x.description, 'quantity', x.quantity, 'amount', x.amount_cents)) from invoice_line_items x where x.invoice_id = i.id))
        order by i.created_at desc) from invoices i where i.client_id = c.id and i.status in ('open', 'paid')), '[]'))
  from clients c join workspaces w on w.id = c.workspace_id join plans p on p.tier = w.plan_tier
  left join lateral (select * from storefronts s where s.workspace_id = w.id order by (s.id = c.storefront_id) desc nulls last, s.created_at limit 1) sf on true
  where c.portal_token_hash = p_token_hash and p.client_portal and w.subscription_status in ('active', 'trialing', 'past_due');
$$;

alter table custom_domains add column if not exists cf_hostname_id text;

-- Only web addresses: a client opens these.
alter table deliverables drop constraint if exists deliverables_link_web, add constraint deliverables_link_web check (link_url ~* '^https?://') not valid;
alter table shared_links drop constraint if exists shared_links_web, add constraint shared_links_web check (url ~* '^https?://') not valid;

-- Clients pay the VA directly, so there is no platform fee.
update plans set connect_fee_bps = 0;

-- Who may call what. (Supabase gives new functions to everyone, so each list names all three.)
revoke execute on function connect_mailbox, claim_outreach, finish_outreach, unsubscribe_info, unsubscribe_lead, log_contract, add_signature, sign_and_send_contract,
  open_contract, contract_signatures, sign_contract, decline_contract, get_portal from public, anon, authenticated;
grant execute on function connect_mailbox, claim_outreach, finish_outreach, unsubscribe_info, unsubscribe_lead, sign_and_send_contract,
  open_contract, contract_signatures, sign_contract, decline_contract, get_portal to service_role;
revoke execute on function disconnect_mailbox, renew_contract_link, void_contract, mark_deposit_paid, create_invoice, set_invoice_status, set_portal_link from public, anon;
grant execute on function disconnect_mailbox, renew_contract_link, void_contract, mark_deposit_paid, create_invoice, set_invoice_status, set_portal_link to authenticated;
revoke execute on function require_member from public, anon, authenticated;

commit;
