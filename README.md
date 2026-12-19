# leancrawl research

A research assistant: ask a question, and an LLM agent searches the web, reads pages
with [leancrawl](https://github.com/M-Wham/leancrawl)'s MCP tools and writes a sourced
summary. Results are saved per user, and questions can re-run on a schedule.

## Architecture

```mermaid
flowchart LR
  user([User]) --> web["Next.js app<br/>(Vercel)"]
  web -- "insert pending run" --> db[("Supabase<br/>Postgres + RLS + Realtime")]
  db -- "Realtime status" --> web
  n8n["n8n<br/>(hourly)"] -- "queue_due_saved_queries()" --> db

  subgraph homelab [Homelab]
    worker["Worker<br/>AI SDK agent"] -- "MCP over HTTP" --> mcp["leancrawl MCP"]
    subgraph sandbox ["sandbox network (no route out)"]
      leancrawl["leancrawl API"]
    end
    mcp --> leancrawl
    leancrawl --> squid["Squid egress proxy<br/>denies private IPs"]
  end

  worker -- "claim / write results" --> db
  worker --> anthropic["Anthropic API"]
  squid --> web2(["Public web"])
```

- **The web app never talks to leancrawl.** It inserts a `pending` row in `research_runs`
  and follows it over Supabase Realtime.
- **The homelab worker** claims runs (`claim_research_run()`, `FOR UPDATE SKIP LOCKED`),
  runs the agent and writes the summary, sources, tool-call count, token usage and status.
  Every connection it makes is outbound, so nothing on the homelab is exposed.
- **leancrawl is sandboxed.** It sits on an internal Docker network with no route out.
  Its only exit is a Squid proxy that refuses private and reserved addresses on every
  request and redirect, so a page cannot trick the agent into reading the LAN (SSRF).
- **Limits** are enforced in Postgres: one active run per user, a daily quota per user,
  a global daily cap, and at most 3 scheduled queries per user (`app_limits` table).
- **The agent** (`lib/agent.ts`) caps tool calls (8 by default), times out after 8 minutes,
  and returns structured output validated with zod.

## Repository

| Path | What |
|---|---|
| `app/`, `components/` | Next.js App Router UI: query form, history, run page, GitHub login |
| `lib/agent.ts` | The research agent (Vercel AI SDK, Claude, tool budget) |
| `lib/leancrawl.ts` | MCP client for leancrawl's tools |
| `worker/` | Homelab worker: queue loop, Supabase store, Dockerfile |
| `supabase/migrations/` | Schema, RLS, queue and limit functions, saved queries |
| `leancrawl/` | Homelab compose stack: leancrawl, MCP, Squid, worker |
| `n8n/` | Scheduled re-runs workflow |

## Setup

### 1. Supabase
1. Create a project and apply the migrations in `supabase/migrations/` in order
   (`supabase db push`, or paste them into the SQL editor).
2. Authentication > Providers: enable **GitHub** with an OAuth app whose callback is
   `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Authentication > URL configuration: add `https://<your-app>/auth/callback` (and
   `http://localhost:3000/auth/callback` for development) to the redirect URLs.

### 2. Homelab
```bash
cd leancrawl
cp .env.example .env               # API_KEY, MCP_AUTH_TOKEN, search backend
cp worker.env.example worker.env   # Supabase service-role key, Anthropic key, MCP token
docker compose up -d --build
```
It builds leancrawl from a clone of [leancrawl](https://github.com/M-Wham/leancrawl) at `../../leancrawl`; set `LEANCRAWL_SRC` if it lives
elsewhere. Then set up the schedule in n8n: see `n8n/README.md`.

### 3. Web app
```bash
cp .env.example .env.local   # Supabase URL and publishable key
npm install
npm run dev
```
Deploy to Vercel with the same two variables. No other secrets go to Vercel.

## Development

```bash
npm test            # vitest: agent, worker, helpers
npm run lint
npm run build
npm run worker      # build and run the worker locally (.env.worker.local)
```
