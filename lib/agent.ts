import {
  generateText,
  isStepCount,
  Output,
  type LanguageModel,
  type ToolSet,
} from "ai";
import { z } from "zod";

export const DEFAULT_MAX_TOOL_CALLS = 8;
/** Whole run, kept under the worker's 10-minute stale-run sweep. */
export const DEFAULT_TOTAL_TIMEOUT_MS = 8 * 60_000;
export const DEFAULT_TOOL_TIMEOUT_MS = 90_000;

export const researchOutputSchema = z.object({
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
      error: string;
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
export function withToolBudget<T extends ToolSet>(tools: T, max: number) {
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
  totalTimeoutMs?: number;
  toolTimeoutMs?: number;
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
      timeout: {
        totalMs: opts.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
        toolMs: opts.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
      },
      onStepEnd: ({ usage }) => {
        inputTokens += usage.inputTokens ?? 0;
        outputTokens += usage.outputTokens ?? 0;
      },
    });
    return {
      status: "done",
      output: result.output,
      toolCalls: budget.used(),
      inputTokens,
      outputTokens,
    };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
      toolCalls: budget.used(),
      inputTokens,
      outputTokens,
    };
  }
}
