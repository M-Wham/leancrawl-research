import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { requireEnv } from "./env";
import { withTimeout } from "./timeout";

/** leancrawl tools the agent may use. `crawl` is left out: too costly per run. */
const ALLOWED_TOOLS = ["search", "scrape", "batch_scrape"] as const;

/** Connecting and listing tools are quick; a stall means the server is unwell. */
const CONNECT_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 5_000;
/** Worst case MCP adds around a run: connect, list tools, close. */
export const MCP_OVERHEAD_MS = 2 * CONNECT_TIMEOUT_MS + CLOSE_TIMEOUT_MS;

/**
 * Opens an MCP client to leancrawl, hands the allowed tools to `fn`,
 * and always closes the client afterwards. Every MCP step has a timeout,
 * so a hung server fails the run instead of stalling the worker.
 */
export async function withLeancrawlTools<R>(
  fn: (tools: ToolSet) => Promise<R>,
): Promise<R> {
  const url = requireEnv("LEANCRAWL_MCP_URL");
  const token = requireEnv("LEANCRAWL_MCP_TOKEN");

  const connecting = createMCPClient({
    transport: {
      type: "http",
      url,
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
    },
  });

  let client: MCPClient;
  try {
    client = await withTimeout(connecting, CONNECT_TIMEOUT_MS, "MCP connect");
  } catch (err) {
    // If the connection completes after the timeout, close it rather than leak it.
    connecting.then((late) => late.close()).catch(() => {});
    throw err;
  }

  try {
    const all = await withTimeout(client.tools(), CONNECT_TIMEOUT_MS, "MCP list tools");
    const tools: ToolSet = {};
    for (const name of ALLOWED_TOOLS) {
      if (all[name]) tools[name] = all[name];
    }
    return await fn(tools);
  } finally {
    await withTimeout(client.close(), CLOSE_TIMEOUT_MS, "MCP close").catch(() => {});
  }
}
