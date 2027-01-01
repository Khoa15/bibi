import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 5174;
const API_PORT = 8001;
const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;
const e2eEnv = {
  BIBI_DB_NAME: "bibi_e2e",
  BIBI_API_PORT: String(API_PORT),
  BIBI_WEB_PORT: String(WEB_PORT),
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
      command: "pnpm exec vite",
      url: BASE_URL,
      reuseExistingServer: false,
      env: e2eEnv,
    },
  ],
});
