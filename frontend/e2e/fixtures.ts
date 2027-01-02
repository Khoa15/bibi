import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, type Page, type TestInfo } from "@playwright/test";
import { DB_NAME } from "./lane";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
export const RECORD_DIR = path.join(E2E_DIR, ".record");
const BACKEND_DIR = path.resolve(E2E_DIR, "..", "..", "backend");

export interface Interaction {
  kind: string;
  testid: string;
}

type Fixtures = {
  resetDatabase: void;
  allowedServerErrors: number[];
  page: Page;
};

// Runs inside the page, before the app's scripts. Reports trusted interactions, and every visible
// button, link, input, select or textarea without a data-testid at the moment it appears in the DOM.
function installRecorder(): void {
  const host = window as unknown as {
    bibiRecord: (interaction: { kind: string; testid: string }) => Promise<void>;
    bibiProblem: (message: string) => Promise<void>;
  };
  const selector = "button, a[href], input:not([type='hidden']), select, textarea";
  const reported = new WeakSet<Element>();

  const recordTrusted = (kind: string, event: Event): void => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const owner = event.target.closest("[data-testid]");
    if (owner === null) return;
    void host.bibiRecord({ kind, testid: owner.getAttribute("data-testid") ?? "" });
  };
  for (const kind of ["click", "input", "change"]) {
    document.addEventListener(kind, (event) => recordTrusted(kind, event), true);
  }

  const isVisible = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  };
  const check = (element: Element): void => {
    if (reported.has(element) || element.hasAttribute("data-testid") || !isVisible(element)) return;
    reported.add(element);
    const label = (element.textContent ?? element.getAttribute("aria-label") ?? "").trim().slice(0, 40);
    void host.bibiProblem(
      `Phần tử tương tác thiếu data-testid: <${element.tagName.toLowerCase()}> "${label}" (${location.pathname})`,
    );
  };
  const scan = (root: Element): void => {
    if (root.matches(selector)) check(root);
    for (const element of root.querySelectorAll(selector)) check(element);
  };

  // Checks run while the element is still in the DOM, so an element shown only for a moment is caught too.
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof Element) scan(node);
      }
    }
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", () => scan(document.documentElement));
}

// Final check: every visible button, link, input, select and textarea must carry its own data-testid.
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
        return `Phần tử tương tác thiếu data-testid: <${element.tagName.toLowerCase()}> "${label}" (${location.pathname})`;
      });
  });
  problems.push(...missing);
}

function saveInteractions(testInfo: TestInfo, interactions: Interaction[]): void {
  mkdirSync(RECORD_DIR, { recursive: true });
  const name = testInfo.titlePath.join(" > ").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 150);
  writeFileSync(path.join(RECORD_DIR, `${name}.json`), JSON.stringify(interactions, null, 2));
}

export const test = base.extend<Fixtures>({
  // Per-test opt-out for the 5xx check. Only the listed statuses are allowed, and only in that test.
  allowedServerErrors: [[], { option: true }],
  resetDatabase: [
    async ({}, use) => {
      execFileSync("uv", ["run", "python", "-m", "tests.reset_e2e"], {
        cwd: BACKEND_DIR,
        env: { ...process.env, BIBI_DB_NAME: DB_NAME },
        stdio: "pipe",
        timeout: 60_000,
      });
      await use();
    },
    { auto: true },
  ],
  page: async ({ page, allowedServerErrors }, use, testInfo) => {
    const interactions: Interaction[] = [];
    const problems: string[] = [];

    await page.exposeBinding("bibiRecord", (_source, interaction: Interaction) => {
      interactions.push(interaction);
    });
    await page.exposeBinding("bibiProblem", (_source, message: string) => {
      problems.push(message);
    });
    await page.addInitScript(installRecorder);
    page.on("pageerror", (error) => problems.push(`Lỗi trên trang: ${error.message}`));
    page.on("response", (response) => {
      const status = response.status();
      if (status >= 500 && !allowedServerErrors.includes(status)) problems.push(`Phản hồi ${response.status()} từ ${response.url()}`);
    });

    await use(page);

    await checkTestIds(page, problems);
    // One round trip so the last recorded events and problems reach Node before the file is written.
    await page.evaluate(() => undefined);
    saveInteractions(testInfo, interactions);
    if (problems.length > 0) throw new Error([...new Set(problems)].join("\n"));
  },
});

export { expect } from "@playwright/test";
