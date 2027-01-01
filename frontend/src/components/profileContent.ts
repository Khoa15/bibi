import type { components } from "../api/schema";

export type ProfileContent = components["schemas"]["ProfileContent"];
export type ColorRole = components["schemas"]["Color"]["role"];

// The editor keeps the text as typed; lists stay as one string with one idea per line.
export interface AudienceForm {
  description: string;
  pains: string;
  desires: string;
}

export interface TraitForm {
  adjective: string;
  explanation: string;
}

export interface ColorForm {
  hex: string;
  role: ColorRole;
}

export interface VoiceForm {
  description: string;
  pronouns: string;
  do: string;
  dont: string;
  samples: string;
}

export interface ProfileForm {
  summary: string;
  audiences: AudienceForm[];
  differentiators: string;
  personality: TraitForm[];
  voice: VoiceForm;
  colors: ColorForm[];
  language: string;
  prohibitions: string;
  needs_confirmation: string;
}

export const MAX_AUDIENCES = 20;
export const MAX_PERSONALITY = 5;
export const MAX_COLORS = 20;

export const ROLE_LABELS: Record<ColorRole, string> = { primary: "Chính", secondary: "Phụ", accent: "Nhấn" };

export const EMPTY_FORM: ProfileForm = {
  summary: "",
  audiences: [],
  differentiators: "",
  personality: [],
  voice: { description: "", pronouns: "", do: "", dont: "", samples: "" },
  colors: [],
  language: "vi",
  prohibitions: "",
  needs_confirmation: "",
};

const MISSING_LABELS: Record<string, string> = {
  summary: "Tóm tắt",
  audiences: "Đối tượng",
  voice: "Giọng văn",
  language: "Ngôn ngữ",
  personality: "Tính cách: cần ít nhất 3 mục, hoặc để trống",
};

// Blank lines are dropped, but each kept line keeps its line number in the text box for error messages.
export function nonBlankLines(text: string): { value: string; line: number }[] {
  return text.split("\n").flatMap((raw, index) => {
    const value = raw.trim();
    return value === "" ? [] : [{ value, line: index + 1 }];
  });
}

function listOf(text: string): string[] {
  return nonBlankLines(text).map((entry) => entry.value);
}

export function toContent(form: ProfileForm): ProfileContent {
  return {
    summary: form.summary.trim(),
    audiences: form.audiences.map((audience) => ({
      description: audience.description.trim(),
      pains: listOf(audience.pains),
      desires: listOf(audience.desires),
    })),
    differentiators: listOf(form.differentiators),
    personality: form.personality.map((trait) => ({
      adjective: trait.adjective.trim(),
      explanation: trait.explanation.trim(),
    })),
    voice: {
      description: form.voice.description.trim(),
      pronouns: form.voice.pronouns.trim(),
      do: listOf(form.voice.do),
      dont: listOf(form.voice.dont),
      samples: listOf(form.voice.samples),
    },
    colors: form.colors.map((color) => ({ hex: color.hex.trim(), role: color.role })),
    language: form.language.trim(),
    prohibitions: listOf(form.prohibitions),
    needs_confirmation: listOf(form.needs_confirmation),
  };
}

export function fromContent(content: ProfileContent): ProfileForm {
  return {
    summary: content.summary,
    audiences: content.audiences.map((audience) => ({
      description: audience.description,
      pains: audience.pains.join("\n"),
      desires: audience.desires.join("\n"),
    })),
    differentiators: content.differentiators.join("\n"),
    personality: content.personality.map((trait) => ({
      adjective: trait.adjective,
      explanation: trait.explanation,
    })),
    voice: {
      description: content.voice.description,
      pronouns: content.voice.pronouns,
      do: content.voice.do.join("\n"),
      dont: content.voice.dont.join("\n"),
      samples: content.voice.samples.join("\n"),
    },
    colors: content.colors.map((color) => ({ hex: color.hex, role: color.role })),
    language: content.language,
    prohibitions: content.prohibitions.join("\n"),
    needs_confirmation: content.needs_confirmation.join("\n"),
  };
}

// Two forms are unsaved-different when their normalised content differs.
export function contentKey(form: ProfileForm): string {
  return JSON.stringify(toContent(form));
}

const EMPTY_TEXT = "(trống)";

function textOf(value: string): string {
  return value.trim() === "" ? EMPTY_TEXT : value;
}

function listText(items: string[]): string {
  return items.length === 0 ? EMPTY_TEXT : items.join("\n");
}

function audienceText(audience: ProfileContent["audiences"][number], index: number): string {
  const lines = [`${index + 1}. ${audience.description}`];
  if (audience.pains.length > 0) lines.push(`Nỗi đau: ${audience.pains.join("; ")}`);
  if (audience.desires.length > 0) lines.push(`Mong muốn: ${audience.desires.join("; ")}`);
  return lines.join("\n");
}

function voiceText(voice: ProfileContent["voice"]): string {
  const lines: string[] = [];
  if (voice.description) lines.push(`Mô tả: ${voice.description}`);
  if (voice.pronouns) lines.push(`Xưng hô: ${voice.pronouns}`);
  if (voice.do.length > 0) lines.push(`Nên dùng: ${voice.do.join("; ")}`);
  if (voice.dont.length > 0) lines.push(`Không dùng: ${voice.dont.join("; ")}`);
  if (voice.samples.length > 0) lines.push(`Câu mẫu: ${voice.samples.join("; ")}`);
  return lines.length === 0 ? EMPTY_TEXT : lines.join("\n");
}

// Every field in display order, with its label and its text, for the read-only view and the comparison.
export function describeFields(content: ProfileContent): { label: string; text: string }[] {
  return [
    { label: "Tóm tắt", text: textOf(content.summary) },
    {
      label: "Đối tượng",
      text: content.audiences.length === 0 ? EMPTY_TEXT : content.audiences.map(audienceText).join("\n\n"),
    },
    { label: "Điểm khác biệt", text: listText(content.differentiators) },
    {
      label: "Tính cách",
      text:
        content.personality.length === 0
          ? EMPTY_TEXT
          : content.personality.map((trait) => `${trait.adjective} – ${trait.explanation}`).join("\n"),
    },
    { label: "Giọng văn", text: voiceText(content.voice) },
    {
      label: "Màu sắc",
      text:
        content.colors.length === 0
          ? EMPTY_TEXT
          : content.colors.map((color) => `${color.hex} (${ROLE_LABELS[color.role]})`).join("\n"),
    },
    { label: "Ngôn ngữ", text: textOf(content.language) },
    { label: "Điều cấm", text: listText(content.prohibitions) },
    { label: "Cần xác nhận", text: listText(content.needs_confirmation) },
  ];
}

export function missingMessage(missing: string[]): string {
  return `Còn thiếu: ${missing.map((code) => MISSING_LABELS[code] ?? code).join(", ")}`;
}
