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

const PROBE_ORIGIN = "http://same-site.invalid";

/**
 * Only same-site paths, so a crafted `next` cannot redirect off the site.
 * Parsed the way a browser would: URL parsing strips tabs and newlines and
 * treats backslashes as slashes, so `/\t/evil.example` becomes `//evil.example`.
 */
export function safeNextPath(next: string | null, fallback = "/protected"): string {
  if (!next || !next.startsWith("/")) return fallback;
  // Control characters and backslashes have no place in our paths.
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const url = new URL(next, PROBE_ORIGIN);
    if (url.origin !== PROBE_ORIGIN) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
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

/** Shown to users when a run fails. Details stay in the worker's logs. */
export const RUN_FAILED_MESSAGE = "The research run failed. Please try again later.";
export const RUN_TIMEOUT_MESSAGE = "The research took too long and was stopped. Try a narrower question.";
