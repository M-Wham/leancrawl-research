-- Saved queries that re-run on a schedule. n8n calls queue_due_saved_queries()
-- every hour with the service role; it inserts `pending` research_runs that the
-- worker picks up like any other run.

create table public.saved_queries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  query text not null check (char_length(query) between 3 and 500),
  schedule text not null default 'weekly' check (schedule in ('daily', 'weekly')),
  enabled boolean not null default true,
  last_queued_at timestamptz,
  created_at timestamptz not null default now()
);

create index saved_queries_user_idx on public.saved_queries (user_id);

alter table public.saved_queries enable row level security;

create policy "own saved queries: read" on public.saved_queries
  for select using (auth.uid() = user_id);
create policy "own saved queries: insert" on public.saved_queries
  for insert with check (auth.uid() = user_id);
create policy "own saved queries: update" on public.saved_queries
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own saved queries: delete" on public.saved_queries
  for delete using (auth.uid() = user_id);

-- Users choose the query, schedule and on/off switch; last_queued_at is the
-- scheduler's.
revoke insert, update on public.saved_queries from anon, authenticated;
grant insert (user_id, query, schedule, enabled) on public.saved_queries to authenticated;
grant update (query, schedule, enabled) on public.saved_queries to authenticated;
revoke all on public.saved_queries from anon;

-- ── Limit on saved queries per user ─────────────────────────────────────────
alter table public.app_limits add column max_saved_per_user int not null default 3;

create function public.enforce_saved_query_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim int;
  n int;
begin
  select max_saved_per_user into lim from public.app_limits where id;
  perform pg_advisory_xact_lock(hashtextextended('saved:' || new.user_id::text, 0));
  select count(*) into n from public.saved_queries where user_id = new.user_id;
  if n >= lim then
    raise exception 'You can save up to % scheduled queries.', lim
      using errcode = 'P0001', hint = 'limit_saved';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_saved_query_limit() from public, anon, authenticated;

create trigger saved_queries_limit
  before insert on public.saved_queries
  for each row execute function public.enforce_saved_query_limit();

-- ── Scheduler entry point (service role only) ───────────────────────────────
-- Queues every enabled saved query that is due. Skips users who already have a
-- run queued or running, so a slow worker does not build a backlog. Stops when
-- the global daily cap is reached. Returns how many runs were queued.
create function public.queue_due_saved_queries() returns int
language plpgsql
set search_path = ''
as $$
declare
  sq record;
  queued int := 0;
begin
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
revoke execute on function public.queue_due_saved_queries() from public, anon, authenticated;
grant execute on function public.queue_due_saved_queries() to service_role;
