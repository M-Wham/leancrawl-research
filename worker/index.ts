/**
 * Research worker. Runs on the homelab next to leancrawl.
 *
 * Claims `pending` research_runs from Supabase, runs the agent with leancrawl's
 * MCP tools and writes the result back. All connections are outbound.
 * Wakes on Realtime insert events, and polls as a fallback.
 */
import { anthropic } from "@ai-sdk/anthropic";
import { createClient } from "@supabase/supabase-js";
import { runResearch } from "../lib/agent";
import { withLeancrawlTools } from "../lib/leancrawl";
import { drain } from "./runner";
import { SupabaseRunStore } from "./store";

const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 10_000);
const SWEEP_MS = 60_000;
const STALE_MINUTES = 10;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function main() {
  // Checked up front so a misconfigured worker fails at start, not per run.
  for (const name of ["ANTHROPIC_API_KEY", "LEANCRAWL_MCP_URL", "LEANCRAWL_MCP_TOKEN"]) {
    requireEnv(name);
  }
  const supabase = createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const store = new SupabaseRunStore(supabase);
  const model = anthropic(process.env.RESEARCH_MODEL ?? "claude-sonnet-5-5");
  const research = (query: string) =>
    withLeancrawlTools((tools) => runResearch({ query, model, tools }));

  let stopping = false;
  let wake: (() => void) | undefined;
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        wake = undefined;
        resolve();
      };
      const timer = setTimeout(done, ms);
      wake = done;
    });

  const stop = (signal: string) => {
    console.log(`${signal}: finishing the current run, then exiting`);
    stopping = true;
    wake?.();
  };
  process.on("SIGTERM", () => stop("SIGTERM"));
  process.on("SIGINT", () => stop("SIGINT"));

  supabase
    .channel("research_runs_inserts")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "research_runs" },
      () => wake?.(),
    )
    .subscribe((status) => console.log(`realtime: ${status}`));

  console.log("worker started");
  let lastSweep = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastSweep > SWEEP_MS) {
        const failed = await store.failStale(STALE_MINUTES);
        if (failed) console.warn(`marked ${failed} stale run(s) as failed`);
        lastSweep = Date.now();
      }
      await drain(store, research, () => stopping);
    } catch (err) {
      // Supabase unreachable and similar: log, back off, try again.
      console.error("worker loop error:", err instanceof Error ? err.message : err);
    }
    if (!stopping) await sleep(POLL_MS);
  }

  await supabase.removeAllChannels();
  console.log("worker stopped");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
