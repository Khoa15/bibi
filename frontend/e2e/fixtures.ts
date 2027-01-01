import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, type Frame, type Page, type TestInfo } from "@playwright/test";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
export const RECORD_DIR = path.join(E2E_DIR, ".record");
const BACKEND_DIR = path.resolve(E2E_DIR, "..", "..", "backend");

export interface Interaction {
  kind: string;
  testid: string;
}

type Fixtures = {
  resetDatabase: void;
  page: Page;
};

// Runs inside the page. Only trusted events (made by a real user or by Playwright's input) are reported.
function installRecorder(): void {
  const host = window as unknown as { bibiRecord: (interaction: Interaction) => Promise<void> };
  const report = (kind: string, event: Event): void => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const owner = event.target.closest("[data-testid]");
    if (owner === null) return;
    void host.bibiRecord({ kind, testid: owner.getAttribute("data-testid") ?? "" });
  };
  for (const kind of ["click", "input", "change"]) {
    document.addEventListener(kind, (event) => report(kind, event), true);
  }
}

// Every visible button, link, input, select and textarea must carry its own data-testid.
async function checkTestIds(page: Page, problems: string[]): Promise<void> {
  const missing = await page.evaluate(() => {
    const selector = "button, a[href], input:not([type='hidden']), select, textarea";
    const visible = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    return Array.from(document.querySelectorAll(selector))
      .filter((element) => visible(element) && !element.hasAttribute("data-testid"))
      .map((element) => {
        const label = (element.textContent ?? element.getAttribute("aria-label") ?? "").trim().slice(0, 40);
        return `<${element.tagName.toLowerCase()}> "${label}" (${location.pathname})`;
      });
  });
  for (const item of missing) problems.push(`Phần tử tương tác thiếu data-testid: ${item}`);
}

async function checkAfterNavigation(page: Page, problems: string[]): Promise<void> {
  try {
    await page.waitForLoadState("load");
    await checkTestIds(page, problems);
  } catch {
    // The page moved on before this check ran. The next navigation or the final check covers it.
  }
}

function saveInteractions(testInfo: TestInfo, interactions: Interaction[]): void {
  mkdirSync(RECORD_DIR, { recursive: true });
  const name = testInfo.titlePath.join(" > ").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 150);
  writeFileSync(path.join(RECORD_DIR, `${name}.json`), JSON.stringify(interactions, null, 2));
}

export const test = base.extend<Fixtures>({
  resetDatabase: [
    async ({}, use) => {
      execFileSync("uv", ["run", "python", "-m", "tests.reset_e2e"], {
        cwd: BACKEND_DIR,
        env: { ...process.env, BIBI_DB_NAME: "bibi_e2e" },
        stdio: "pipe",
        timeout: 60_000,
      });
      await use();
    },
    { auto: true },
  ],
  page: async ({ page }, use, testInfo) => {
    const interactions: Interaction[] = [];
    const problems: string[] = [];
    const navigationChecks: Promise<void>[] = [];

    await page.exposeBinding("bibiRecord", (_source, interaction: Interaction) => {
      interactions.push(interaction);
    });
    await page.addInitScript(installRecorder);
    page.on("pageerror", (error) => problems.push(`Lỗi trên trang: ${error.message}`));
    page.on("response", (response) => {
      if (response.status() >= 500) problems.push(`Phản hồi ${response.status()} từ ${response.url()}`);
    });
    page.on("framenavigated", (frame: Frame) => {
      if (frame === page.mainFrame()) navigationChecks.push(checkAfterNavigation(page, problems));
    });

    await use(page);

    await Promise.all(navigationChecks);
    await checkTestIds(page, problems);
    // One round trip so the last recorded events reach Node before the file is written.
    await page.evaluate(() => undefined);
    saveInteractions(testInfo, interactions);
    if (problems.length > 0) throw new Error(problems.join("\n"));
  },
});

export { expect } from "@playwright/test";
