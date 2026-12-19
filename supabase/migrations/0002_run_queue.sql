-- research_runs becomes a job queue: the web app inserts `pending` rows, the
-- homelab worker (service role) claims them, runs the agent and writes results.

-- ── Columns and status ──────────────────────────────────────────────────────
alter table public.research_runs drop constraint research_runs_status_check;
alter table public.research_runs
  add constraint research_runs_status_check
    check (status in ('pending', 'running', 'done', 'failed')),
  add constraint research_runs_query_length
    check (char_length(query) between 1 and 500),
  add column error text,
  add column started_at timestamptz,
  add column finished_at timestamptz,
  add column attempts int not null default 0,
  alter column user_id set default auth.uid();

create index research_runs_pending_idx
  on public.research_runs (created_at) where status = 'pending';
create index research_runs_user_created_idx
  on public.research_runs (user_id, created_at desc);

-- ── Who may write what ──────────────────────────────────────────────────────
-- Users insert only their query; status, results and counters keep their
-- defaults, so nobody can create a fake `done` run. Only the worker updates.
revoke insert, update, delete on public.research_runs from anon, authenticated;
grant insert (user_id, query) on public.research_runs to authenticated;

-- ── Usage limits ────────────────────────────────────────────────────────────
-- One row; edit it to change limits without a migration. No policies, so only
-- the service role and the table owner can read or change it.
create table public.app_limits (
  id boolean primary key default true check (id),
  max_active_per_user int not null default 1,
  max_daily_per_user int not null default 10,
  max_daily_global int not null default 100
);
alter table public.app_limits enable row level security;
insert into public.app_limits default values;

-- Per-user limits apply to signed-in users. The global cap applies to every
-- insert, including scheduled runs inserted by the service role. Counts are
-- over a rolling 24 hours.
create function public.enforce_run_limits() returns trigger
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
revoke execute on function public.enforce_run_limits() from public, anon, authenticated;

create trigger research_runs_limits
  before insert on public.research_runs
  for each row execute function public.enforce_run_limits();

-- ── Worker functions (service role only) ────────────────────────────────────
-- Claims the oldest pending run. SKIP LOCKED lets several workers run safely.
create function public.claim_research_run() returns setof public.research_runs
language sql
set search_path = ''
as $$
  update public.research_runs r
     set status = 'running', started_at = now(), attempts = r.attempts + 1
   where r.id = (
     select id from public.research_runs
      where status = 'pending'
      order by created_at
      for update skip locked
      limit 1)
  returning r.*;
$$;

-- Fails runs stuck in `running` (worker crashed or was killed). Returns the count.
create function public.fail_stale_research_runs(max_age interval default '10 minutes')
returns int
language sql
set search_path = ''
as $$
  with failed as (
    update public.research_runs
       set status = 'failed', error = 'Timed out: the worker stopped before finishing.',
           finished_at = now()
     where status = 'running' and started_at < now() - max_age
    returning 1)
  select count(*)::int from failed;
$$;

revoke execute on function public.claim_research_run() from public, anon, authenticated;
revoke execute on function public.fail_stale_research_runs(interval) from public, anon, authenticated;
grant execute on function public.claim_research_run() to service_role;
grant execute on function public.fail_stale_research_runs(interval) to service_role;

-- ── Realtime ────────────────────────────────────────────────────────────────
-- Users get change events for their own rows only (the select policy applies).
alter publication supabase_realtime add table public.research_runs;
