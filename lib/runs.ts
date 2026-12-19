export type RunStatus = "pending" | "running" | "done" | "failed";

export interface RunSource {
  url: string;
  title: string;
  note: string;
}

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

export const RUN_COLUMNS =
  "id, query, status, summary, sources, tool_calls, input_tokens, output_tokens, error, created_at, started_at, finished_at";

export const QUERY_MAX_LENGTH = 500;

export function isActive(status: RunStatus): boolean {
  return status === "pending" || status === "running";
}

/** Only same-site paths, so a crafted `next` cannot redirect off the site. */
export function safeNextPath(next: string | null, fallback = "/protected"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")
    ? next
    : fallback;
}
