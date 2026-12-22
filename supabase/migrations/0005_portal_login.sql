-- "Sign in with The Virtual Circle": which VA Bootcamp (LMS Portal) login opens which account here.
-- Only the server (service role) reads or writes these tables: RLS is on with no policies, and the
-- public roles have no grants, so a signed-in user can neither see nor create a connection directly.

create table if not exists portal_links (
  portal_uid  text primary key,               -- the Portal account's id
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists portal_pending (   -- recognised by the Portal, not connected yet
  token_hash  text primary key,
  portal_uid  text not null,
  name        text not null default '',
  expires_at  timestamptz not null
);

create table if not exists portal_tickets (   -- each ticket works once
  ticket_hash text primary key,
  expires_at  timestamptz not null
);

alter table portal_links   enable row level security;
alter table portal_pending enable row level security;
alter table portal_tickets enable row level security;
revoke all on portal_links, portal_pending, portal_tickets from public, anon, authenticated;
grant select, insert, update, delete on portal_links, portal_pending, portal_tickets to service_role;
