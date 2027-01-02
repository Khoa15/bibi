import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

// Real files made by ffmpeg, once per run, in the run's temp directory (see playwright.config.ts).
function mediaDir(): string {
  const root = process.env.BIBI_E2E_TMP;
  if (root === undefined) throw new Error("BIBI_E2E_TMP chưa được đặt");
  const dir = path.join(root, "media");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "pipe", timeout: 120_000 });
}

function make(name: string, build: (output: string) => string[]): string {
  const output = path.join(mediaDir(), name);
  if (!existsSync(output)) ffmpeg(build(output));
  return output;
}

export function photoJpg(): string {
  return make("cay-xanh.jpg", (output) => ["-f", "lavfi", "-i", "testsrc=size=640x480:rate=1", "-frames:v", "1", output]);
}

export function photoPng(): string {
  return make("bien-bao.png", (output) => ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=1", "-frames:v", "1", output]);
}

export function clipMp4(): string {
  return make("gioi-thieu.mp4", (output) => [
    "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", "-t", "2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", output,
  ]);
}

export function clipMov(): string {
  return make("hau-truong.mov", (output) => [
    "-f", "lavfi", "-i", "testsrc=size=320x240:rate=25", "-t", "1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", output,
  ]);
}

// A clip big enough that its upload takes a moment, so the page is still sending when a test leaves it.
// Four copies, so the queue still has waiting files after the first one starts.
export function heavyClips(): string[] {
  const source = make("nang.mp4", (output) => [
    "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30", "-t", "4",
    "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "100M", "-pix_fmt", "yuv420p", output,
  ]);
  return [1, 2, 3, 4].map((index) => {
    const copy = path.join(mediaDir(), `nang-${index}.mp4`);
    if (!existsSync(copy)) copyFileSync(source, copy);
    return copy;
  });
}

// A file that is not media; the server must refuse it by its content.
export function notMedia(): string {
  const file = path.join(mediaDir(), "ghi-chu.txt");
  if (!existsSync(file)) writeFileSync(file, "Đây là ghi chú, không phải ảnh hay video.\n");
  return file;
}
