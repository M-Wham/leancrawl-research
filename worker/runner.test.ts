import { describe, expect, it } from "vitest";
import type { ResearchResult } from "../lib/agent";
import { drain, processOne, toRunUpdate, type RunStore, type RunUpdate } from "./runner";

function fakeStore(queries: string[]) {
  const pending = queries.map((query, i) => ({ id: `run-${i}`, query }));
  const finished = new Map<string, RunUpdate>();
  const store: RunStore = {
    claim: async () => pending.shift() ?? null,
    finish: async (id, update) => {
      finished.set(id, update);
    },
    failStale: async () => 0,
  };
  return { store, finished };
}

const done: ResearchResult = {
  status: "done",
  output: {
    summary: "Answer.",
    sources: [{ url: "https://example.com", title: "Example", note: "n" }],
  },
  toolCalls: 3,
  inputTokens: 100,
  outputTokens: 20,
};

describe("toRunUpdate", () => {
  it("maps a done result to row columns", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(toRunUpdate(done, now)).toEqual({
      status: "done",
      summary: "Answer.",
      sources: done.status === "done" ? done.output.sources : [],
      tool_calls: 3,
      input_tokens: 100,
      output_tokens: 20,
      error: null,
      finished_at: "2026-12-19T12:00:00.000Z",
    });
  });

  it("keeps usage and the error on failure", () => {
    const update = toRunUpdate({
      status: "failed",
      error: "boom",
      toolCalls: 2,
      inputTokens: 50,
      outputTokens: 0,
    });
    expect(update).toMatchObject({
      status: "failed",
      summary: null,
      sources: [],
      error: "boom",
      tool_calls: 2,
      input_tokens: 50,
    });
  });
});

describe("processOne", () => {
  it("returns false on an empty queue", async () => {
    const { store } = fakeStore([]);
    expect(await processOne(store, async () => done)).toBe(false);
  });

  it("runs the claimed query and saves the result", async () => {
    const { store, finished } = fakeStore(["what is x?"]);
    const seen: string[] = [];
    await processOne(store, async (q) => {
      seen.push(q);
      return done;
    });
    expect(seen).toEqual(["what is x?"]);
    expect(finished.get("run-0")?.status).toBe("done");
  });

  it("marks the run failed when the researcher throws", async () => {
    const { store, finished } = fakeStore(["q"]);
    await processOne(store, async () => {
      throw new Error("LEANCRAWL_MCP_URL is not set");
    });
    expect(finished.get("run-0")).toMatchObject({
      status: "failed",
      error: "LEANCRAWL_MCP_URL is not set",
    });
  });
});

describe("drain", () => {
  it("processes every pending run", async () => {
    const { store, finished } = fakeStore(["a", "b", "c"]);
    expect(await drain(store, async () => done, () => false)).toBe(3);
    expect(finished.size).toBe(3);
  });

  it("stops between runs when asked", async () => {
    const { store, finished } = fakeStore(["a", "b", "c"]);
    let stop = false;
    const n = await drain(
      store,
      async () => {
        stop = true;
        return done;
      },
      () => stop,
    );
    expect(n).toBe(1);
    expect(finished.size).toBe(1);
  });
});
