-- 0006: keep every workspace's records its own. Safe to run more than once; does not depend on 0005.
--
-- Row-level security checks a row's own workspace_id. It did not check the records the row points to, so a signed-in user could
-- add a package, quote, booking or availability to another VA's public page, or make themselves a "client user" of someone
-- else's client and read those contracts. Now a row may only point to records of its own workspace.
begin;

create or replace function enforce_same_workspace() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  new_row jsonb := to_jsonb(new);
  old_row jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  i int; col text; parent text; ref uuid; owner uuid;
begin
  for i in 0 .. tg_nargs - 1 by 2 loop
    col := tg_argv[i]; parent := tg_argv[i + 1];
    ref := (new_row ->> col)::uuid;
    if ref is null then continue; end if;
    if old_row is not null and old_row ->> col = new_row ->> col and old_row ->> 'workspace_id' = new_row ->> 'workspace_id' then continue; end if;
    owner := null;
    execute format('select workspace_id from public.%I where id = $1', parent) into owner using ref;
    -- (no owner: a shared platform record, such as a template; a missing record is the foreign key's to refuse)
    if owner is not null and owner is distinct from (new_row ->> 'workspace_id')::uuid then
      raise exception '% belongs to another workspace', col using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;
revoke all on function enforce_same_workspace() from public;

-- One trigger on every table that has a workspace and points to another table that has one (read from the foreign keys).
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass::text as tbl,
           string_agg(quote_literal(a.attname) || ', ' || quote_literal(p.relname), ', ' order by a.attname) as args
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_class p on p.oid = c.confrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_attribute f on f.attrelid = c.confrelid and f.attnum = c.confkey[1] and f.attname = 'id' and f.atttypid = 'uuid'::regtype
    where c.contype = 'f' and array_length(c.conkey, 1) = 1 and t.relnamespace = 'public'::regnamespace and p.relnamespace = 'public'::regnamespace
      and exists (select 1 from pg_attribute w where w.attrelid = c.conrelid and w.attname = 'workspace_id' and not w.attisdropped)
      and exists (select 1 from pg_attribute w where w.attrelid = c.confrelid and w.attname = 'workspace_id' and not w.attisdropped)
    group by c.conrelid
  loop
    execute format('drop trigger if exists trg_same_workspace on %s', r.tbl);
    execute format('create trigger trg_same_workspace before insert or update on %s for each row execute function enforce_same_workspace(%s)', r.tbl, r.args);
  end loop;
end $$;

-- An admin manages members, but cannot demote, remove or create an owner.
drop policy if exists admin_manage on workspace_members;
create policy admin_manage on workspace_members for all to authenticated
  using (is_workspace_admin(workspace_id) and role <> 'owner')
  with check (is_workspace_admin(workspace_id) and role <> 'owner');

-- Whether a domain is verified is for the server to say. A member can add a domain or remove it, nothing else.
revoke insert, update on custom_domains from authenticated;
grant insert (workspace_id, storefront_id, hostname) on custom_domains to authenticated;

commit;
