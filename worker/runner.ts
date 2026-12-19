import type { ResearchResult } from "../lib/agent";
import { RUN_FAILED_MESSAGE, RUN_TIMEOUT_MESSAGE } from "../lib/runs";
import { TimeoutError, withTimeout } from "../lib/timeout";

export interface ClaimedRun {
  id: string;
  query: string;
}

/** Storage the worker needs. Supabase in production, a fake in tests. */
export interface RunStore {
  /** Atomically moves the oldest `pending` run to `running` and returns it. */
  claim(): Promise<ClaimedRun | null>;
  /**
   * Writes the result if the run is still `running`. Returns false when it no
   * longer is (for example a stale-run sweep already failed it).
   */
  finish(id: string, update: RunUpdate): Promise<boolean>;
  /** Fails stuck runs: `running` older than `runningMinutes`, `pending` older than 30 min. */
  expireStale(runningMinutes: number): Promise<number>;
}

export type Researcher = (query: string) => Promise<ResearchResult>;

/** Column values written to `research_runs` when a run ends. */
export interface RunUpdate {
  status: "done" | "failed";
  summary: string | null;
  sources: unknown[];
  tool_calls: number;
  input_tokens: number;
  output_tokens: number;
  /** User-facing text only. Internal details go to the worker log. */
  error: string | null;
  finished_at: string;
}

export function toRunUpdate(result: ResearchResult, now = new Date()): RunUpdate {
  const common = {
    tool_calls: result.toolCalls,
    input_tokens: result.inputTokens,
    output_tokens: result.outputTokens,
    finished_at: now.toISOString(),
  };
  return result.status === "done"
    ? {
        ...common,
        status: "done",
        summary: result.output.summary,
        sources: result.output.sources,
        error: null,
      }
    : {
        ...common,
        status: "failed",
        summary: null,
        sources: [],
        error: result.timedOut ? RUN_TIMEOUT_MESSAGE : RUN_FAILED_MESSAGE,
      };
}

export interface ProcessOptions {
  /** Watchdog for the whole run, MCP connection included. Below the 10-minute sweep. */
  runTimeoutMs?: number;
  /** Waits between attempts to save the result. */
  finishRetryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Claims and runs one pending run. Returns false when the queue is empty.
 * Any error (leancrawl unreachable, a hang, a crash) still ends the run as
 * `failed` with its usage, so it never stays `running`.
 */
export async function processOne(
  store: RunStore,
  research: Researcher,
  opts: ProcessOptions = {},
): Promise<boolean> {
  const {
    runTimeoutMs = 9 * 60_000,
    finishRetryDelaysMs = [1_000, 3_000, 9_000],
    sleep = defaultSleep,
  } = opts;

  const run = await store.claim();
  if (!run) return false;

  let result: ResearchResult;
  try {
    result = await withTimeout(research(run.query), runTimeoutMs, "research run");
  } catch (err) {
    result = {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
      timedOut: err instanceof TimeoutError,
      toolCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
  }
  if (result.status === "failed") console.error(`run ${run.id} failed: ${result.error}`);

  const update = toRunUpdate(result);
  for (let attempt = 0; ; attempt++) {
    try {
      const saved = await store.finish(run.id, update);
      if (!saved) console.warn(`run ${run.id}: no longer running, result not saved`);
      break;
    } catch (err) {
      if (attempt >= finishRetryDelaysMs.length) throw err;
      console.warn(`run ${run.id}: saving result failed, retrying: ${String(err)}`);
      await sleep(finishRetryDelaysMs[attempt]);
    }
  }
  console.log(`run ${run.id}: ${result.status}, ${result.toolCalls} tool calls`);
  return true;
}

/** Processes runs until the queue is empty or `shouldStop` returns true. */
export async function drain(
  store: RunStore,
  research: Researcher,
  shouldStop: () => boolean,
  opts?: ProcessOptions,
): Promise<number> {
  let n = 0;
  while (!shouldStop() && (await processOne(store, research, opts))) n++;
  return n;
}
