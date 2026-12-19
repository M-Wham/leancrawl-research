-- Saved agent runs. One row per research request.
create table public.research_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  query text not null,
  summary text,
  sources jsonb not null default '[]'::jsonb,
  tool_calls int not null default 0,
  input_tokens int,
  output_tokens int,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  created_at timestamptz not null default now()
);

alter table public.research_runs enable row level security;

create policy "own runs: read" on public.research_runs
  for select using (auth.uid() = user_id);
create policy "own runs: insert" on public.research_runs
  for insert with check (auth.uid() = user_id);
