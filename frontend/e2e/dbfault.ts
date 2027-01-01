import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "backend");

const SCRIPT = `
import sys
from sqlalchemy import text
from bibi.config import get_settings
from bibi.db import session_scope

name = get_settings().db_name
if not name.endswith("_e2e"):
    raise SystemExit(f"Từ chối đổi bảng: database {name} không kết thúc bằng _e2e")
sql = {
    "hide": "RENAME TABLE products TO products_hidden_e2e",
    "show": "RENAME TABLE products_hidden_e2e TO products",
}[sys.argv[1]]
with session_scope() as session:
    session.execute(text(sql))
`;

// Renames the products table away or back on the e2e database, so the real API fails with a server error.
export function setProductsTable(action: "hide" | "show"): void {
  execFileSync("uv", ["run", "python", "-c", SCRIPT, action], {
    cwd: BACKEND_DIR,
    env: { ...process.env, BIBI_DB_NAME: "bibi_e2e" },
    stdio: "pipe",
    timeout: 60_000,
  });
}
