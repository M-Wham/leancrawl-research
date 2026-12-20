# leancrawl-research: plan

## Status (2026-12-19)
- Live: web app on Vercel, Supabase (migrations 0001–0005), worker, leancrawl, MCP,
  Squid egress and n8n on a homelab LXC. End-to-end runs verified from the live site.
- Remaining: demo GIF in the README; tune `app_limits` from real token usage.

## Architecture
- Vercel app: auth, UI, inserts `pending` rows. Never talks to leancrawl.
- Homelab worker: claims `pending` rows from Supabase, runs the agent, writes results.
  Outbound connections only. Wakes on Realtime inserts, polls every 30 s as a fallback.
- leancrawl + MCP + Squid egress: sandboxed stack in `leancrawl/`. The worker reaches
  MCP at `http://mcp:3001/mcp`; leancrawl reaches the web only through Squid, which
  refuses private and reserved addresses.
- n8n (hourly) calls `queue_due_saved_queries()` to queue scheduled re-runs.
- The run page follows the user's own row over Realtime, with a 5 s poll while the run is active.

## Reliability
- Each run has a tool budget (8), an agent timeout (8 min) and a worker watchdog that
  aborts the run and still records its token usage.
- Stuck runs (`pending` 30 min, `running` 15 min; ages in `app_limits`) are failed by
  `expire_stale_runs()`: on each insert for that user, by the scheduler, and by a worker
  sweep every 5 min.
- Users see generic failure messages; details stay in the worker log.

## Limits
- Per user: 1 active run, 10 runs a day, 3 saved queries. Global: 100 runs a day.
- All in the `app_limits` table, enforced by triggers. Anthropic console spend limit as
  the backstop.

## Decided
- Worker in this repo with an esbuild bundle (option 1A).
- Combined limits: per-user concurrent + daily quota + global daily cap.
- leancrawl is never exposed publicly; the sandbox network and egress proxy contain SSRF.
