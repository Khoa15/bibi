// Who wrote an idea, series or post: the server records "mcp" for Claude and "user" for the person.
export function sourceText(source: "user" | "mcp"): string {
  return source === "mcp" ? "do Claude thêm" : "do bạn thêm";
}
