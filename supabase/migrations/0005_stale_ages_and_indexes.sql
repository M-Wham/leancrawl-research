-- Stale-run ages live in app_limits, so the worker sweep, the insert trigger
-- and the scheduler all use one setting that can change without a migration.
alter table public.app_limits
  add column stale_pending_age interval not null default '30 minutes',
  -- Must exceed the worker's per-run watchdog (about 9.5 minutes, worker/runner.ts).
  add column stale_running_age interval not null default '15 minutes';

drop function public.expire_stale_runs(uuid, interval, interval);

create function public.expire_stale_runs(p_user_id uuid default null) returns int
language sql
security definer
set search_path = ''
as $$
  with lim as (
    select stale_pending_age, stale_running_age from public.app_limits where id
  ), expired as (
    update public.research_runs r
       set status = 'failed',
           finished_at = now(),
           -- The timeout text matches RUN_TIMEOUT_MESSAGE in lib/runs.ts.
           error = case r.status
             when 'pending' then 'The research service was unavailable, so this run never started. Please try again.'
             else 'The research took too long and was stopped. Try a narrower question.'
           end
      from lim
     where (p_user_id is null or r.user_id = p_user_id)
       and ((r.status = 'pending' and r.created_at < now() - lim.stale_pending_age)
         or (r.status = 'running' and r.started_at < now() - lim.stale_running_age))
    returning 1)
  select count(*)::int from expired;
$$;
revoke execute on function public.expire_stale_runs(uuid) from public, anon, authenticated;
grant execute on function public.expire_stale_runs(uuid) to service_role;

-- The stale sweep looks up running rows by start time.
create index research_runs_running_idx on public.research_runs (started_at)
  where status = 'running';
-- The global daily cap counts all runs in the last 24 hours.
create index research_runs_created_idx on public.research_runs (created_at);

-- Match the app and saved_queries: at least 3 characters. Not validated, so
-- any older row is left alone; new rows are checked.
alter table public.research_runs
  add constraint research_runs_query_min_length check (char_length(query) >= 3) not valid;
