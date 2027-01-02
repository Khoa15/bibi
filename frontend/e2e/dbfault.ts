import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DB_NAME } from "./lane";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend");

// Only these tables can be renamed away; the script refuses any other name.
export type FaultTable = "products" | "activity_log";

const SCRIPT = `
import sys
from sqlalchemy import text
from bibi.config import get_settings
from bibi.db import session_scope

name = get_settings().db_name
if not name.endswith("_e2e"):
    raise SystemExit(f"Từ chối đổi bảng: database {name} không kết thúc bằng _e2e")
action, table = sys.argv[1], sys.argv[2]
if table not in ("products", "activity_log"):
    raise SystemExit(f"Từ chối đổi bảng: {table} không nằm trong danh sách được phép")
hidden = f"{table}_hidden_e2e"
sql = {
    "hide": f"RENAME TABLE {table} TO {hidden}",
    "show": f"RENAME TABLE {hidden} TO {table}",
}[action]
with session_scope() as session:
    session.execute(text(sql))
`;

// Renames a table away or back on the e2e database, so the real API fails with a server error.
export function setTable(table: FaultTable, action: "hide" | "show"): void {
  execFileSync("uv", ["run", "python", "-c", SCRIPT, action, table], {
    cwd: BACKEND_DIR,
    env: { ...process.env, BIBI_DB_NAME: DB_NAME },
    stdio: "pipe",
    timeout: 60_000,
  });
}
