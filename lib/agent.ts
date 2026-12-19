import {
  generateText,
  isStepCount,
  Output,
  type LanguageModel,
  type ToolSet,
} from "ai";
import { z } from "zod";
import { isHttpUrl } from "./runs";

const DEFAULT_MAX_TOOL_CALLS = 8;
/** Whole agent run. The worker's watchdog is derived from it. */
export const DEFAULT_TOTAL_TIMEOUT_MS = 8 * 60_000;
const TOOL_TIMEOUT_MS = 90_000;

const researchOutputSchema = z.object({
  summary: z.string().describe("A concise answer to the research query."),
  sources: z
    .array(
      z.object({
        url: z.string(),
        title: z.string(),
        note: z.string().describe("What this source contributed."),
      }),
    )
    .describe("Pages actually fetched and used for the summary."),
});

export type ResearchOutput = z.infer<typeof researchOutputSchema>;

export type ResearchResult =
  | {
      status: "done";
      output: ResearchOutput;
      toolCalls: number;
      inputTokens: number;
      outputTokens: number;
    }
  | {
      status: "failed";
      /** Internal detail for logs. Never shown to users as is. */
      error: string;
      timedOut: boolean;
      toolCalls: number;
      inputTokens: number;
      outputTokens: number;
    };

const SYSTEM_PROMPT = `You are a research assistant.
Use the web tools to find and read pages relevant to the user's query, then answer it.
Only cite pages you actually fetched. Be concise and factual.
You have a limited tool budget: prefer a search followed by a few targeted scrapes.`;

/**
 * Wraps every tool so that at most `max` executions happen across the run.
 * Calls past the budget return an error result without touching the tool,
 * which also covers several parallel calls arriving in one step.
 */
function withToolBudget<T extends ToolSet>(tools: T, max: number) {
  let used = 0;
  const wrapped = {} as T;
  for (const [name, t] of Object.entries(tools)) {
    const execute = t.execute;
    wrapped[name as keyof T] = {
      ...t,
      execute: execute
        ? async (...args: Parameters<typeof execute>) => {
            if (used >= max) {
              return { error: "Tool budget exhausted. Write your answer now." };
            }
            used++;
            return execute(...args);
          }
        : undefined,
    } as T[keyof T];
  }
  return { tools: wrapped, used: () => used, exhausted: () => used >= max };
}

export async function runResearch(opts: {
  query: string;
  model: LanguageModel;
  tools: ToolSet;
  maxToolCalls?: number;
  /** Aborts the run (the worker's watchdog). Usage so far is still returned. */
  abortSignal?: AbortSignal;
}): Promise<ResearchResult> {
  const max = opts.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
  const budget = withToolBudget(opts.tools, max);
  // Accumulated per step so token usage survives a failure mid-run.
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    const result = await generateText({
      model: opts.model,
      system: SYSTEM_PROMPT,
      prompt: opts.query,
      tools: budget.tools,
      output: Output.object({ schema: researchOutputSchema }),
      // Once the budget is spent, force a final answer without tools.
      prepareStep: () => (budget.exhausted() ? { toolChoice: "none" } : {}),
      // Hard ceiling: one step per tool call, plus the final answer and slack.
      stopWhen: isStepCount(max + 2),
      // A slow tool returns a tool error the model can work around.
      timeout: { totalMs: DEFAULT_TOTAL_TIMEOUT_MS, toolMs: TOOL_TIMEOUT_MS },
      abortSignal: opts.abortSignal,
      onStepEnd: ({ usage }) => {
        inputTokens += usage.inputTokens ?? 0;
        outputTokens += usage.outputTokens ?? 0;
      },
    });
    return {
      status: "done",
      // Sources become links in the UI: drop anything that is not http(s),
      // e.g. a javascript: URL planted by a page the agent read. RunView checks
      // again at render, which also covers rows saved before this filter.
      output: {
        ...result.output,
        sources: result.output.sources.filter((s) => isHttpUrl(s.url)),
      },
      toolCalls: budget.used(),
      inputTokens,
      outputTokens,
    };
  } catch (err) {
    return failedResult(err, {
      timedOut: opts.abortSignal?.aborted,
      toolCalls: budget.used(),
      inputTokens,
      outputTokens,
    });
  }
}

/** A failed result from an error, keeping whatever usage was recorded. */
export function failedResult(
  err: unknown,
  extra: { timedOut?: boolean; toolCalls?: number; inputTokens?: number; outputTokens?: number } = {},
): Extract<ResearchResult, { status: "failed" }> {
  return {
    status: "failed",
    error: err instanceof Error ? err.message : String(err),
    timedOut: extra.timedOut || isTimeout(err),
    toolCalls: extra.toolCalls ?? 0,
    inputTokens: extra.inputTokens ?? 0,
    outputTokens: extra.outputTokens ?? 0,
  };
}

export function isTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // AbortSignal.timeout and our withTimeout both reject with a TimeoutError.
  return err.name === "TimeoutError";
}
