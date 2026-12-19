import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";

/** leancrawl tools the agent may use. `crawl` is left out: too costly per run. */
export const ALLOWED_TOOLS = ["search", "scrape", "batch_scrape"] as const;

/**
 * Opens an MCP client to leancrawl, hands the allowed tools to `fn`,
 * and always closes the client afterwards.
 */
export async function withLeancrawlTools<R>(
  fn: (tools: ToolSet) => Promise<R>,
): Promise<R> {
  const url = process.env.LEANCRAWL_MCP_URL;
  const token = process.env.LEANCRAWL_MCP_TOKEN;
  if (!url) throw new Error("LEANCRAWL_MCP_URL is not set");
  if (!token) throw new Error("LEANCRAWL_MCP_TOKEN is not set");

  let client: MCPClient | undefined;
  try {
    client = await createMCPClient({
      transport: {
        type: "http",
        url,
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
      },
    });
    const all = await client.tools();
    const tools: ToolSet = {};
    for (const name of ALLOWED_TOOLS) {
      if (all[name]) tools[name] = all[name];
    }
    return await fn(tools);
  } finally {
    await client?.close();
  }
}
