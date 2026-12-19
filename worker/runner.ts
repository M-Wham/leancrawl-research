import type { ResearchResult } from "../lib/agent";

export interface ClaimedRun {
  id: string;
  query: string;
}

/** Storage the worker needs. Supabase in production, a fake in tests. */
export interface RunStore {
  /** Atomically moves the oldest `pending` run to `running` and returns it. */
  claim(): Promise<ClaimedRun | null>;
  finish(id: string, update: RunUpdate): Promise<void>;
  /** Fails runs stuck in `running` longer than `maxAgeMinutes`. Returns the count. */
  failStale(maxAgeMinutes: number): Promise<number>;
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
    : { ...common, status: "failed", summary: null, sources: [], error: result.error };
}

/**
 * Claims and runs one pending run. Returns false when the queue is empty.
 * Errors outside the agent (for example leancrawl unreachable) still end the
 * run as `failed`, so it never stays `running`.
 */
export async function processOne(store: RunStore, research: Researcher): Promise<boolean> {
  const run = await store.claim();
  if (!run) return false;

  let result: ResearchResult;
  try {
    result = await research(run.query);
  } catch (err) {
    result = {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
      toolCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
    };
  }
  await store.finish(run.id, toRunUpdate(result));
  console.log(`run ${run.id}: ${result.status}, ${result.toolCalls} tool calls`);
  return true;
}

/** Processes runs until the queue is empty or `shouldStop` returns true. */
export async function drain(
  store: RunStore,
  research: Researcher,
  shouldStop: () => boolean,
): Promise<number> {
  let n = 0;
  while (!shouldStop() && (await processOne(store, research))) n++;
  return n;
}
