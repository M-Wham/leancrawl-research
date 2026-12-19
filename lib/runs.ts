import type { SupabaseClient } from "@supabase/supabase-js";
import type { ResearchOutput } from "./agent";

export type RunStatus = "pending" | "running" | "done" | "failed";

/** One cited page, as the agent's output schema defines it. */
export type RunSource = ResearchOutput["sources"][number];

/** A research_runs row as the signed-in user can read it. */
export interface ResearchRun {
  id: string;
  query: string;
  status: RunStatus;
  summary: string | null;
  sources: RunSource[];
  tool_calls: number;
  input_tokens: number | null;
  output_tokens: number | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

const RUN_COLUMNS =
  "id, query, status, summary, sources, tool_calls, input_tokens, output_tokens, error, created_at, started_at, finished_at";

/** Also enforced by check constraints (migrations 0003 and 0005). */
export const QUERY_MIN_LENGTH = 3;
export const QUERY_MAX_LENGTH = 500;

export const SCHEDULES = ["daily", "weekly"] as const;
type Schedule = (typeof SCHEDULES)[number];

export interface SavedQuery {
  id: string;
  query: string;
  schedule: Schedule;
  last_queued_at: string | null;
}

/** One run by id. RLS returns null for another user's run. */
export async function getRun(supabase: SupabaseClient, id: string): Promise<ResearchRun | null> {
  const { data } = await supabase
    .from("research_runs")
    .select(RUN_COLUMNS)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<ResearchRun, { merge: false }>();
  return data;
}

export function isActive(status: RunStatus): boolean {
  return status === "pending" || status === "running";
}

/** True for absolute http(s) URLs. Anything else (javascript:, data:, …) must not become a link. */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Shown to users when a run fails. Details stay in the worker's logs.
 * Migration 0004 (expire_stale_runs) writes the same timeout text: keep in step.
 */
export const RUN_FAILED_MESSAGE = "The research run failed. Please try again later.";
export const RUN_TIMEOUT_MESSAGE = "The research took too long and was stopped. Try a narrower question.";
