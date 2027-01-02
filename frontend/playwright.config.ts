import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 5174;
const API_PORT = 8001;
const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;
// One temp directory per run, outside the repo; the global teardown removes it with everything in it.
process.env.BIBI_E2E_TMP ??= mkdtempSync(path.join(tmpdir(), "bibi-e2e-"));
const e2eEnv = {
  BIBI_DB_NAME: "bibi_e2e",
  BIBI_API_PORT: String(API_PORT),
  BIBI_WEB_PORT: String(WEB_PORT),
  BIBI_STORAGE_DIR: path.join(process.env.BIBI_E2E_TMP, "storage"),
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  outputDir: "./test-results",
  globalTeardown: "./e2e/coverage.teardown.ts",
  use: { baseURL: BASE_URL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: `uv run uvicorn bibi.main:app --host 127.0.0.1 --port ${API_PORT}`,
      cwd: "../backend",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: e2eEnv,
    },
    {
      // The user's own dev server on 5173 holds Vite's project lock; this one runs on its own port.
      command: "pnpm exec vite --bypass-lock",
      url: BASE_URL,
      reuseExistingServer: false,
      env: e2eEnv,
    },
  ],
});
