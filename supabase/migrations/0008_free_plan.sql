-- 0008: the Free plan. Run 0007 first, as its own query. Safe to run more than once.
--
-- Free = one published storefront with packages and booking, on the platform's domain with its badge. No lead credits, outreach
-- email, AI generations or published funnels. Every new workspace starts here, and one whose subscription ends comes back here.
-- A Free workspace is ('free', 'active'), so the public pages, which ask for an active workspace, need no exception.
begin;

insert into plans (tier, name, monthly_price_cents, annual_price_cents_per_month, lead_credits_monthly, lead_channels, emails_monthly,
                   active_campaigns_limit, ai_generations_monthly, active_contracts_limit, storefronts_limit, custom_domain,
                   remove_powered_by, client_portal, white_label_portal, custom_sow_templates, connect_fee_bps, funnels_limit, funnel_ab_testing)
values ('free', 'Free', 0, 0, 0, '{}', 0, 0, 0, 1, 1, false, false, false, false, false, 150, 0, false)
on conflict (tier) do nothing;

alter table workspaces alter column plan_tier set default 'free', alter column subscription_status set default 'active';

-- Coming down to Free: what the plan does not include stops. Nothing is deleted, so it can be switched on again after an upgrade.
create or replace function apply_free_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update storefronts set is_published = false
   where workspace_id = new.id and is_published
     and id <> (select id from storefronts where workspace_id = new.id and is_published order by created_at, id limit 1);
  update funnels   set status = 'draft'  where workspace_id = new.id and status = 'published';
  update campaigns set status = 'paused' where workspace_id = new.id and status = 'active';
  delete from credit_drips where workspace_id = new.id and released_at is null;
  update usage_periods set period_end = now() where workspace_id = new.id and period_start < now() and period_end > now();
  return new;
end $$;
revoke all on function apply_free_plan() from public;
drop trigger if exists trg_apply_free_plan on workspaces;
create trigger trg_apply_free_plan after update of plan_tier on workspaces
  for each row when (new.plan_tier = 'free' and old.plan_tier <> 'free') execute function apply_free_plan();

-- The storefront limit counted pages only when one was added. A page switched off by a downgrade must not be switched on again.
create or replace function enforce_published_storefronts() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select p.storefronts_limit into lim from workspaces w join plans p on p.tier = w.plan_tier where w.id = new.workspace_id for update of w;
  select count(*) into cnt from storefronts where workspace_id = new.workspace_id and is_published and id <> new.id;
  if cnt >= lim then raise exception 'Your plan includes % published storefront(s)', lim using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function enforce_published_storefronts() from public;
drop trigger if exists trg_published_storefronts on storefronts;
create trigger trg_published_storefronts before update of is_published on storefronts
  for each row when (new.is_published and not old.is_published) execute function enforce_published_storefronts();

-- Workspaces made before this that never paid, or stopped.
update workspaces set plan_tier = 'free', subscription_status = 'active'
 where subscription_status not in ('active', 'trialing', 'past_due');

commit;
