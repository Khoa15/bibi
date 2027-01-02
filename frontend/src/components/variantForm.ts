import type { components } from "../api/schema";

type VariantOut = components["schemas"]["VariantOut"];
type VariantUpdate = components["schemas"]["VariantUpdate"];
export type PostKind = VariantOut["type"];

export const MAX_HOOKS = 10;
export const MAX_ASSETS = 10;
export const KIND_LABELS: Record<PostKind, string> = { text: "Chữ", photo: "Ảnh", video: "Video", reel: "Reel" };

// What the editor shows. picked is the row index of the chosen hook, so editing its text keeps the pick.
export interface VariantForm {
  type: PostKind;
  hooks: string[];
  picked: number | null;
  body: string;
  assetIds: number[];
}

export function formOf(variant: VariantOut): VariantForm {
  const index = variant.chosen_hook === null ? -1 : variant.hooks.indexOf(variant.chosen_hook);
  return {
    type: variant.type,
    hooks: [...variant.hooks],
    picked: index < 0 ? null : index,
    body: variant.body,
    assetIds: variant.assets.map((asset) => asset.id),
  };
}

// Blank hooks are not sent; the pick is sent only when its row has text.
export function updateOf(form: VariantForm, revision: number): VariantUpdate {
  const picked = form.picked === null ? undefined : form.hooks[form.picked];
  return {
    revision,
    type: form.type,
    body: form.body,
    hooks: form.hooks.filter((hook) => hook.trim() !== ""),
    chosen_hook: picked !== undefined && picked.trim() !== "" ? picked : null,
    asset_ids: form.assetIds,
  };
}

// The same text the server keeps: picked hook, blank line, body, skipping blank parts.
export function previewOf(form: VariantForm): string {
  const picked = form.picked === null ? undefined : form.hooks[form.picked];
  return [picked, form.body].filter((part): part is string => part !== undefined && part.trim() !== "").join("\n\n");
}

export function countOf(text: string): number {
  return [...text].length;
}

export function isChanged(form: VariantForm, base: VariantForm): boolean {
  return JSON.stringify(form) !== JSON.stringify(base);
}

export function addHook(form: VariantForm): VariantForm {
  if (form.hooks.length >= MAX_HOOKS) return form;
  return { ...form, hooks: [...form.hooks, ""] };
}

export function setHook(form: VariantForm, index: number, text: string): VariantForm {
  return { ...form, hooks: form.hooks.map((hook, i) => (i === index ? text : hook)) };
}

// Removing the picked row clears the pick; a pick after the removed row moves up one.
export function removeHook(form: VariantForm, index: number): VariantForm {
  const picked = form.picked === null || form.picked === index ? null : form.picked > index ? form.picked - 1 : form.picked;
  return { ...form, hooks: form.hooks.filter((_, i) => i !== index), picked };
}

// Adds a hook for a reused revision; returns null when the list is already full.
export function hookIndexFor(form: VariantForm, hook: string): { form: VariantForm; index: number } | null {
  const existing = form.hooks.indexOf(hook);
  if (existing >= 0) return { form, index: existing };
  if (form.hooks.length >= MAX_HOOKS) return null;
  return { form: { ...form, hooks: [...form.hooks, hook] }, index: form.hooks.length };
}

export function toggleAsset(form: VariantForm, assetId: number): VariantForm {
  if (form.assetIds.includes(assetId)) return { ...form, assetIds: form.assetIds.filter((id) => id !== assetId) };
  if (form.assetIds.length >= MAX_ASSETS) return form;
  return { ...form, assetIds: [...form.assetIds, assetId] };
}

export function moveAsset(form: VariantForm, index: number, step: -1 | 1): VariantForm {
  const target = index + step;
  if (target < 0 || target >= form.assetIds.length) return form;
  const ids = [...form.assetIds];
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return { ...form, assetIds: ids };
}

const MISSING_TEXT: Record<string, string> = {
  text: "chưa có chữ",
  chosen_hook: "chưa chọn câu mở đầu",
};

const MISSING_ASSETS: Record<PostKind, string> = {
  text: "Bài chữ không kèm file, hãy bỏ hết ảnh và video",
  photo: "Bài ảnh cần 1 đến 10 ảnh, không kèm video",
  video: "Bài video cần đúng một video, không kèm ảnh",
  reel: "Bài reel cần đúng một video, không kèm ảnh",
};

// Words for the reasons that stop approval; empty when nothing is missing.
export function missingWords(missing: string[], type: PostKind): string[] {
  return missing.map((item) => (item === "assets" ? MISSING_ASSETS[type] : (MISSING_TEXT[item] ?? item)));
}

// Row on screen for each hook the server receives in order; blank rows are not sent.
export function sentHookRows(form: VariantForm): number[] {
  return form.hooks.flatMap((hook, row) => (hook.trim() === "" ? [] : [row]));
}

// Moves "hooks.N" server messages (N is the position among the sent hooks) back to the row on screen.
export function rowErrors(fields: Record<string, string>, rows: number[]): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [name, message] of Object.entries(fields)) {
    const match = /^hooks\.(\d+)$/.exec(name);
    if (match === null) {
      mapped[name] = message;
      continue;
    }
    const position = Number(match[1]);
    mapped[`hooks.${rows[position] ?? position}`] = message;
  }
  return mapped;
}

export type DiffPart = "type" | "hooks" | "assets";
export const DIFF_TEXT: Record<DiffPart, string> = { type: "loại bài", hooks: "câu mở đầu", assets: "tài nguyên" };

function sameList<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

// The parts whose saved values differ from the server's version, in a fixed order. Blank hooks are not saved, so they are not compared.
export function differencesOf(form: VariantForm, server: VariantOut): DiffPart[] {
  const saved = updateOf(form, 0);
  const parts: DiffPart[] = [];
  if (saved.type !== server.type) parts.push("type");
  if (!sameList(saved.hooks, server.hooks) || saved.chosen_hook !== server.chosen_hook) parts.push("hooks");
  if (!sameList(saved.asset_ids, server.assets.map((asset) => asset.id))) parts.push("assets");
  return parts;
}
