-- 0007: adds the plan name 'free'. On its own because Postgres cannot use a new enum value in the same transaction that adds it.
-- Run this file first, then 0008_free_plan.sql as a separate query.
alter type plan_tier add value if not exists 'free' before 'starter';
