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

// Noise keeps the file large (about 250 MB), so the upload takes a moment and the page is still sending when a test leaves it.
export function heavyClip(): string {
  return make("nang.mp4", (output) => [
    "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30,noise=alls=100:allf=t+u", "-t", "8",
    "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "200M", "-pix_fmt", "yuv420p", output,
  ]);
}

// Two small photos that wait in the queue behind the heavy clip; they upload in milliseconds once started.
export function waitingPhotos(): string[] {
  return [1, 2].map((index) => {
    const copy = path.join(mediaDir(), `cho-${index}.png`);
    if (!existsSync(copy)) copyFileSync(photoPng(), copy);
    return copy;
  });
}

// A file that is not media; the server must refuse it by its content.
export function notMedia(): string {
  const file = path.join(mediaDir(), "ghi-chu.txt");
  if (!existsSync(file)) writeFileSync(file, "Đây là ghi chú, không phải ảnh hay video.\n");
  return file;
}
