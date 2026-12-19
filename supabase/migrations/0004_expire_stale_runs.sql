-- Stuck runs must never lock a user out. A `pending` run counts toward the
-- one-active-run limit, so if the worker is down it would block the user for
-- good. Expire stuck runs in the database itself: before each insert (for that
-- user), before each scheduler pass, and from the worker's periodic sweep.

create function public.expire_stale_runs(
  p_user_id uuid default null,
  pending_age interval default '30 minutes',
  running_age interval default '15 minutes'
) returns int
language sql
security definer
set search_path = ''
as $$
  with expired as (
    update public.research_runs
       set status = 'failed',
           finished_at = now(),
           error = case status
             when 'pending' then 'The research service was unavailable, so this run never started. Please try again.'
             else 'The research took too long and was stopped. Try a narrower question.'
           end
     where (p_user_id is null or user_id = p_user_id)
       and ((status = 'pending' and created_at < now() - pending_age)
         or (status = 'running' and started_at < now() - running_age))
    returning 1)
  select count(*)::int from expired;
$$;
revoke execute on function public.expire_stale_runs(uuid, interval, interval) from public, anon, authenticated;
grant execute on function public.expire_stale_runs(uuid, interval, interval) to service_role;

-- Replaced by expire_stale_runs.
drop function public.fail_stale_research_runs(interval);

-- Same checks as 0002, plus clearing this user's stuck runs first.
create or replace function public.enforce_run_limits() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim public.app_limits;
  n int;
begin
  select * into lim from public.app_limits where id;

  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' then
    -- Serialise inserts per user so two at once cannot both pass the checks.
    perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
    perform public.expire_stale_runs(new.user_id);

    select count(*) into n from public.research_runs
      where user_id = new.user_id and status in ('pending', 'running');
    if n >= lim.max_active_per_user then
      raise exception 'You already have a research run in progress. Wait for it to finish.'
        using errcode = 'P0001', hint = 'limit_active';
    end if;

    select count(*) into n from public.research_runs
      where user_id = new.user_id and created_at > now() - interval '24 hours';
    if n >= lim.max_daily_per_user then
      raise exception 'Daily limit reached: % runs in 24 hours.', lim.max_daily_per_user
        using errcode = 'P0001', hint = 'limit_daily_user';
    end if;
  end if;

  select count(*) into n from public.research_runs
    where created_at > now() - interval '24 hours';
  if n >= lim.max_daily_global then
    raise exception 'The service has reached its daily run limit. Try again tomorrow.'
      using errcode = 'P0001', hint = 'limit_daily_global';
  end if;

  return new;
end;
$$;

-- Same as 0003, plus clearing stuck runs first so they do not block schedules.
create or replace function public.queue_due_saved_queries() returns int
language plpgsql
set search_path = ''
as $$
declare
  sq record;
  queued int := 0;
begin
  perform public.expire_stale_runs();

  for sq in
    select s.id, s.user_id, s.query
      from public.saved_queries s
     where s.enabled
       and (s.last_queued_at is null
            or s.last_queued_at < now() - case s.schedule
                 when 'daily' then interval '23 hours'
                 else interval '6 days 23 hours' end)
       and not exists (
         select 1 from public.research_runs r
          where r.user_id = s.user_id and r.status in ('pending', 'running'))
     order by s.last_queued_at nulls first
     for update of s skip locked
  loop
    -- Re-check: an earlier iteration may have queued a run for this user.
    if exists (select 1 from public.research_runs r
                where r.user_id = sq.user_id and r.status in ('pending', 'running')) then
      continue;
    end if;
    begin
      insert into public.research_runs (user_id, query) values (sq.user_id, sq.query);
    exception when raise_exception then
      -- Global daily cap from enforce_run_limits: stop for this hour.
      exit;
    end;
    update public.saved_queries set last_queued_at = now() where id = sq.id;
    queued := queued + 1;
  end loop;
  return queued;
end;
$$;
