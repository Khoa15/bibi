import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_DIR } from "./fixtures";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(E2E_DIR, "..", "src");
const ATTRIBUTE = "data-testid";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

function exercisedIds(): Set<string> {
  const ids = new Set<string>();
  if (!existsSync(RECORD_DIR)) return ids;
  for (const name of readdirSync(RECORD_DIR)) {
    const interactions = JSON.parse(readFileSync(path.join(RECORD_DIR, name), "utf8")) as { testid: string }[];
    for (const interaction of interactions) ids.add(interaction.testid);
  }
  return ids;
}

// Run by ./dev e2e, which sets BIBI_E2E_FULL=1 only when no test filter was given.
export default async function coverageTeardown(): Promise<void> {
  // Storage and media of this run live only in the temp directory, so it goes whatever the check says.
  if (process.env.BIBI_E2E_TMP !== undefined) rmSync(process.env.BIBI_E2E_TMP, { recursive: true, force: true });
  if (process.env.BIBI_E2E_FULL !== "1") {
    console.log("Bỏ qua kiểm tra độ phủ data-testid: lần chạy này không phải cả bộ test.");
    return;
  }

  const problems: string[] = [];
  const declared = new Map<string, string>();
  for (const file of sourceFiles(SRC_DIR)) {
    const text = readFileSync(file, "utf8");
    const relative = path.relative(SRC_DIR, file);
    const literals = [...text.matchAll(/data-testid="([^"\n]*)"/g)];
    const occurrences = text.split(ATTRIBUTE).length - 1;
    if (literals.length !== occurrences) {
      problems.push(`${relative}: data-testid phải là chuỗi cố định, ví dụ data-testid="nut-sao-chep"`);
    }
    for (const literal of literals) declared.set(literal[1], relative);
  }

  const exercised = exercisedIds();
  const untouched = [...declared.entries()].filter(([id]) => !exercised.has(id));
  if (untouched.length > 0) {
    const list = untouched.map(([id, file]) => `  ${id} (src/${file})`).join("\n");
    problems.push(`Các data-testid chưa được bấm hoặc gõ trong test nào:\n${list}`);
  }

  if (problems.length > 0) throw new Error(problems.join("\n"));
  console.log(`Độ phủ data-testid đủ: ${declared.size} id đều đã được bấm hoặc gõ.`);
}
