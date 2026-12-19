# leancrawl-research

A research assistant where an LLM agent calls leancrawl's MCP tools
to fetch and summarise web pages, saving results per user.

## Stack
- Next.js (App Router, TypeScript), from the official `with-supabase` starter
- Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/mcp`), zod for structured output
- Supabase: Postgres, row-level security, GitHub OAuth (`supabase/migrations/`)
- n8n self-hosted on the homelab (`n8n/docker-compose.yml`) for scheduled re-runs
- vitest for tests; deploy on Vercel

## leancrawl
Source lives in `~/Projects/leancrawl` (public repo M-Wham/leancrawl) (`npm run mcp` starts the MCP server).
Use its MCP tools through the AI SDK MCP client, never by copying its code here.

## Conventions
- Check current AI SDK docs (ai-sdk.dev) before using an API: names change between majors.
- Every agent run caps tool calls and records token usage and status in `research_runs`.
- Secrets only in `.env.local` (gitignored); keep `.env.example` in step with new vars.
- Run `npm run lint`, `npm test` and `npm run build` before committing.

## Planning
Planning notes go in `docs/PLAN.md`.
