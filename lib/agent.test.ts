import { tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runResearch } from "./agent";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const answer = JSON.stringify({
  summary: "Answer.",
  sources: [{ url: "https://example.com", title: "Example", note: "Main source" }],
});

function toolCallStep(ids: string[]) {
  return {
    content: ids.map((id) => ({
      type: "tool-call" as const,
      toolCallId: id,
      toolName: "scrape",
      input: '{"url":"https://example.com"}',
    })),
    finishReason: { unified: "tool-calls" as const, raw: undefined },
    usage,
    warnings: [],
  };
}

const finalStep = {
  content: [{ type: "text" as const, text: answer }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
};

function fakeScrape() {
  const calls: string[] = [];
  const scrape = tool({
    description: "Scrape a page",
    inputSchema: z.object({ url: z.string() }),
    execute: async ({ url }) => {
      calls.push(url);
      return { markdown: "page text" };
    },
  });
  return { calls, tools: { scrape } };
}

describe("runResearch", () => {
  it("returns structured output, tool count and summed usage", async () => {
    const { calls, tools } = fakeScrape();
    const model = new MockLanguageModelV4({
      doGenerate: [toolCallStep(["c1"]), finalStep],
    });

    const result = await runResearch({ query: "q", model, tools });

    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    expect(result.output.sources[0].url).toBe("https://example.com");
    expect(calls).toHaveLength(1);
    expect(result.toolCalls).toBe(1);
    expect(result.inputTokens).toBe(20);
    expect(result.outputTokens).toBe(10);
  });

  it("enforces the tool-call cap, including parallel calls in one step", async () => {
    const { calls, tools } = fakeScrape();
    const model = new MockLanguageModelV4({
      doGenerate: [toolCallStep(["c1", "c2", "c3"]), finalStep],
    });

    const result = await runResearch({ query: "q", model, tools, maxToolCalls: 2 });

    expect(calls).toHaveLength(2);
    expect(result.toolCalls).toBe(2);
    expect(result.status).toBe("done");
    // After the budget is spent the final step must not offer tools.
    expect(model.doGenerateCalls[1].toolChoice).toEqual({ type: "none" });
  });

  it("drops sources that are not http(s) links", async () => {
    const { tools } = fakeScrape();
    const injected = JSON.stringify({
      summary: "Answer.",
      sources: [
        { url: "javascript:alert(document.cookie)", title: "Click me", note: "planted" },
        { url: "https://example.com", title: "Example", note: "real" },
      ],
    });
    const model = new MockLanguageModelV4({
      doGenerate: [{ ...finalStep, content: [{ type: "text" as const, text: injected }] }],
    });

    const result = await runResearch({ query: "q", model, tools });

    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    expect(result.output.sources.map((s) => s.url)).toEqual(["https://example.com"]);
  });

  it("reports failure with usage recorded so far", async () => {
    const { tools } = fakeScrape();
    let call = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        if (call++ === 0) return toolCallStep(["c1"]);
        throw new Error("provider down");
      },
    });

    const result = await runResearch({ query: "q", model, tools });

    expect(result.status).toBe("failed");
    if (result.status !== "failed") return;
    expect(result.error).toContain("provider down");
    expect(result.timedOut).toBe(false);
    expect(result.toolCalls).toBe(1);
    expect(result.inputTokens).toBe(10);
  });
});
