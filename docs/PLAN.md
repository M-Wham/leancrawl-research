# leancrawl-research: plan

## Status (2026-12-19)
- Done in code: phases 1–5 below, plus the README (phase 6).
- Remaining, manual: apply migrations to the Supabase project, enable GitHub OAuth,
  deploy to Vercel, start the homelab stack, import the n8n workflow, record a demo GIF,
  set an Anthropic console spend limit, then tune `app_limits` from real token usage.
- Not tested yet: the UI against a real Supabase project, Realtime events, and a full
  agent run with a real Anthropic key. Migrations and the worker were tested against
  plain Postgres + PostgREST with stand-ins for Supabase's auth schema.


## Architecture
- Vercel app: auth, UI, inserts `pending` rows. Never talks to leancrawl.
- Homelab worker: claims `pending` rows from Supabase, runs the agent, writes results. Outbound connections only.
- leancrawl + MCP + Squid egress: sandboxed stack in `leancrawl/` (done). Worker reaches MCP at `http://mcp:3001/mcp`.
- UI follows progress through Supabase Realtime on the user's own row.

## Done
- Phase 1 agent core: `lib/agent.ts`, `lib/leancrawl.ts`, tests.
- leancrawl HTTP MCP transport, sandboxed compose stack, egress proxy.

## Phase 2: queue schema
- Migration 0002: status gains `running`; add `error text`, `started_at`, `finished_at`, `attempts int`.
- Index on `(status, created_at)` for claiming; index on `(user_id, created_at desc)` for history.
- `claim_research_run()` SQL function: `update ... where id = (select ... for update skip locked limit 1) returning *`, so two workers never take one row.
- Keep RLS: users read and insert own rows only. No user update policy; only the worker (service role) writes results.
- Add `research_runs` to the `supabase_realtime` publication.
- Usage limits in a `before insert` trigger with clear error messages:
  - 1 concurrent `pending`/`running` run per user.
  - ~10 runs per user per day.
  - Global daily cap (e.g. 100) as a circuit breaker.
  - Limits in a small `app_limits` table so they change without a migration.
- Set an Anthropic console spend limit as the backstop. Tune numbers from real token usage.

## Phase 3: worker
- Worker lives in this repo (`worker/`), importing `lib/`. Keep `lib/` free of Next-only imports (lint rule).
- `worker/index.ts`: loop: claim a run, `withLeancrawlTools` + `runResearch`, update the row with summary, sources, `tool_calls`, tokens, status, error.
- Wake-up: Realtime insert events, plus polling every ~10 s as a fallback.
- Expire stuck `running` rows (e.g. older than 10 min) back to `failed`.
- Graceful shutdown on SIGTERM: finish or fail the current run.
- `worker/Dockerfile`: esbuild bundle of `worker/index.ts` into one file, run on `node:22-alpine`; add a `worker` service to `leancrawl/docker-compose.yml` on `sandbox` + `edge`.
- Env (homelab only): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `LEANCRAWL_MCP_URL`, `LEANCRAWL_MCP_TOKEN`.
- Tests: claim/update logic with a fake Supabase client; failure paths record status and usage.

## Phase 4: web app
- Server action `createRun(query)`: auth check, insert `pending`, redirect to run page.
- Pages: query form, history list, `app/protected/runs/[id]` with Realtime status.
- GitHub OAuth in Supabase.
- Remove `LEANCRAWL_MCP_*` and `N8N_WEBHOOK_SECRET` from the Vercel `.env.example`.

## Phase 5: n8n schedules
- `saved_queries` table; n8n cron inserts `pending` rows with the service role. No webhook route needed.
- Export the workflow JSON into `n8n/`.

## Phase 6: ship
- Deploy to Vercel, run the homelab stack, README with architecture diagram and demo GIF.
- Copy the agreed plan into `docs/PLAN.md`.

## Decided
- Worker in this repo with an esbuild bundle (option 1A).
- Combined limits: per-user concurrent + daily quota + global daily cap.
