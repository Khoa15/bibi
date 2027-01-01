import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend");

// Starts the real MCP server on the e2e database, calls one tool, and always stops the process again.
// A failed call throws with the text the server gave Claude.
export async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.BIBI_DB_NAME = "bibi_e2e";
  const transport = new StdioClientTransport({
    command: "uv",
    args: ["run", "python", "-m", "bibi.mcp_server"],
    cwd: BACKEND_DIR,
    env,
  });
  const client = new Client({ name: "bibi-e2e", version: "0.0.0" });
  try {
    await client.connect(transport);
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) {
      const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
      throw new Error(text);
    }
    return result.structuredContent;
  } finally {
    await client.close();
  }
}
