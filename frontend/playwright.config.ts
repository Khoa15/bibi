import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { API_PORT, DB_NAME, LANE, WEB_PORT, WEB_URL } from "./e2e/lane";

// ./dev e2e sets BIBI_E2E_CHECK=1 to run only the coverage check, which needs no servers.
const checkOnly = process.env.BIBI_E2E_CHECK === "1";
// One temp directory per run, outside the repo; the global teardown removes it with everything in it.
if (!checkOnly) process.env.BIBI_E2E_TMP ??= mkdtempSync(path.join(tmpdir(), "bibi-e2e-"));
const e2eEnv = {
  BIBI_DB_NAME: DB_NAME,
  BIBI_API_PORT: String(API_PORT),
  BIBI_WEB_PORT: String(WEB_PORT),
  BIBI_STORAGE_DIR: path.join(process.env.BIBI_E2E_TMP ?? "", "storage"),
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  // Sharded runs split tests one by one so the three lanes finish at about the same time.
  fullyParallel: process.env.BIBI_E2E_SHARDED === "1",
  retries: 0,
  reporter: "list",
  outputDir: LANE === 1 ? "./test-results" : `./test-results/lane-${LANE}`,
  globalTeardown: "./e2e/coverage.teardown.ts",
  use: { baseURL: WEB_URL },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: checkOnly
    ? undefined
    : [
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
          url: WEB_URL,
          reuseExistingServer: false,
          env: e2eEnv,
        },
      ],
});
