import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { DB_NAME } from "./lane";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend");

export interface McpSession {
  // A failed call throws with the text the server gave Claude.
  call(name: string, args: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
}

// Starts the real MCP server on the e2e database. Many calls can share this one process.
export async function openSession(): Promise<McpSession> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.BIBI_DB_NAME = DB_NAME;
  const transport = new StdioClientTransport({
    command: "uv",
    args: ["run", "python", "-m", "bibi.mcp_server"],
    cwd: BACKEND_DIR,
    env,
  });
  const client = new Client({ name: "bibi-e2e", version: "0.0.0" });
  try {
    await client.connect(transport);
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
  return {
    async call(name, args) {
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) {
        const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
        throw new Error(text);
      }
      return result.structuredContent;
    },
    close: () => client.close(),
  };
}

// Starts the real MCP server, calls one tool, and always stops the process again.
export async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const session = await openSession();
  try {
    return await session.call(name, args);
  } finally {
    await session.close();
  }
}
