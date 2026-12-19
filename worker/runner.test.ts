import { describe, expect, it } from "vitest";
import type { ResearchResult } from "../lib/agent";
import { RUN_FAILED_MESSAGE, RUN_TIMEOUT_MESSAGE } from "../lib/runs";
import { drain, processOne, toRunUpdate, type RunStore, type RunUpdate } from "./runner";

function fakeStore(queries: string[], opts: { finishFailures?: number; stillRunning?: boolean } = {}) {
  const pending = queries.map((query, i) => ({ id: `run-${i}`, query }));
  const finished = new Map<string, RunUpdate>();
  let failuresLeft = opts.finishFailures ?? 0;
  let finishCalls = 0;
  const store: RunStore = {
    claim: async () => pending.shift() ?? null,
    finish: async (id, update) => {
      finishCalls++;
      if (failuresLeft > 0) {
        failuresLeft--;
        throw new Error("503 from Supabase");
      }
      if (opts.stillRunning === false) return false;
      finished.set(id, update);
      return true;
    },
    expireStale: async () => 0,
  };
  return { store, finished, finishCalls: () => finishCalls };
}

const noSleep = async () => {};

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

  it("keeps usage on failure but shows users a generic message", () => {
    const update = toRunUpdate({
      status: "failed",
      error: "connect ECONNREFUSED http://mcp:3001/mcp",
      timedOut: false,
      toolCalls: 2,
      inputTokens: 50,
      outputTokens: 0,
    });
    expect(update).toMatchObject({
      status: "failed",
      summary: null,
      sources: [],
      error: RUN_FAILED_MESSAGE,
      tool_calls: 2,
      input_tokens: 50,
    });
    expect(update.error).not.toContain("mcp:3001");
  });

  it("says when a run timed out", () => {
    const update = toRunUpdate({
      status: "failed",
      error: "x",
      timedOut: true,
      toolCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(update.error).toBe(RUN_TIMEOUT_MESSAGE);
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

  it("marks the run failed, without internals, when the researcher throws", async () => {
    const { store, finished } = fakeStore(["q"]);
    await processOne(store, async () => {
      throw new Error("LEANCRAWL_MCP_URL is not set");
    });
    expect(finished.get("run-0")).toMatchObject({ status: "failed", error: RUN_FAILED_MESSAGE });
  });

  it("aborts the run at the watchdog and keeps its usage", async () => {
    const { store, finished } = fakeStore(["slow"]);
    await processOne(
      store,
      (_q, signal) =>
        new Promise<ResearchResult>((resolve) => {
          signal.addEventListener("abort", () =>
            resolve({
              status: "failed",
              error: "aborted",
              timedOut: signal.aborted,
              toolCalls: 2,
              inputTokens: 300,
              outputTokens: 0,
            }),
          );
        }),
      { runTimeoutMs: 20 },
    );
    expect(finished.get("run-0")).toMatchObject({
      status: "failed",
      error: RUN_TIMEOUT_MESSAGE,
      tool_calls: 2,
      input_tokens: 300,
    });
  });

  it("fails a run that hangs, so the queue keeps moving", async () => {
    const { store, finished } = fakeStore(["hangs"]);
    await processOne(store, () => new Promise<ResearchResult>(() => {}), {
      runTimeoutMs: 20,
      abortGraceMs: 20,
    });
    expect(finished.get("run-0")).toMatchObject({ status: "failed", error: RUN_TIMEOUT_MESSAGE });
  });

  it("retries saving the result after a transient error", async () => {
    const { store, finished, finishCalls } = fakeStore(["q"], { finishFailures: 2 });
    await processOne(store, async () => done, { sleep: noSleep });
    expect(finishCalls()).toBe(3);
    expect(finished.get("run-0")?.input_tokens).toBe(100);
  });

  it("gives up after the last retry", async () => {
    const { store } = fakeStore(["q"], { finishFailures: 10 });
    await expect(
      processOne(store, async () => done, { sleep: noSleep, finishRetryDelaysMs: [0, 0] }),
    ).rejects.toThrow("503");
  });

  it("does not fail when the run was already swept", async () => {
    const { store, finished } = fakeStore(["q"], { stillRunning: false });
    expect(await processOne(store, async () => done)).toBe(true);
    expect(finished.size).toBe(0);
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
