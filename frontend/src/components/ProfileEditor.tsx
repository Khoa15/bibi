import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useBlocker, useParams } from "react-router";
import { ApiError, api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { productQuery } from "../pages/ProductPage";
import { FormField, splitError } from "./FormField";
import { LoadError } from "./LoadError";
import {
  EMPTY_FORM,
  MAX_AUDIENCES,
  MAX_COLORS,
  MAX_PERSONALITY,
  ROLE_LABELS,
  contentKey,
  describeFields,
  fromContent,
  missingMessage,
  nonBlankLines,
  toContent,
  type AudienceForm,
  type ColorForm,
  type ProfileForm,
  type TraitForm,
  type VoiceForm,
} from "./profileContent";

type ProfileState = components["schemas"]["ProfileState"];
type ProfileOut = components["schemas"]["ProfileOut"];

// Also used by the history tab, so both read the same cache entry.
export function profileQuery(id: number) {
  return {
    queryKey: ["product", id, "profile"],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}/profile", { params: { path: { product_id: id } } })),
  };
}

// The text the server holds: the draft, or the active version with revision 0 when there is no draft.
interface Base {
  revision: number;
  form: ProfileForm;
}

interface Editor {
  form: ProfileForm;
  base: Base;
}

interface Placed {
  slots: Record<string, string[]>;
  loose: string[];
}

const NO_ERRORS: Placed = { slots: {}, loose: [] };
const DISCARD_CONFLICT = "Nháp đã thay đổi từ lúc bạn đọc, chưa bỏ. Hãy xem bản mới rồi bỏ lại.";
const VALID_HEX = /^#[0-9A-Fa-f]{6}$/;

function baseOf(state: ProfileState): Base {
  const source: ProfileOut | null = state.draft ?? state.active;
  return {
    revision: state.draft?.revision ?? 0,
    form: source === null ? EMPTY_FORM : fromContent(source.content),
  };
}

function labelOf(state: ProfileState): string {
  if (state.draft !== null) {
    return state.draft.source === "mcp" ? "Nháp · do Claude đề xuất" : "Nháp · do bạn sửa";
  }
  if (state.active !== null) return `Đang dùng · phiên bản ${state.active.version ?? ""}`;
  return "Chưa có hồ sơ";
}

function missingOf(error: ApiError): string[] {
  const value = error.details?.missing;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

const LIST_FIELDS: Record<string, (form: ProfileForm) => string> = {
  differentiators: (form) => form.differentiators,
  prohibitions: (form) => form.prohibitions,
  needs_confirmation: (form) => form.needs_confirmation,
};

const VOICE_LISTS = ["do", "dont", "samples"] as const;

// Turns server paths such as content.voice.do.3 into the slot of the field they belong to.
// A list line gets its number in the text box, so "Dòng 4" matches what the user sees.
function placeErrors(fields: Record<string, string>, form: ProfileForm): Placed {
  const placed: Placed = { slots: {}, loose: [] };
  const add = (slot: string, message: string) => {
    placed.slots[slot] = [...(placed.slots[slot] ?? []), message];
  };
  const addLine = (slot: string, text: string, index: number, message: string) => {
    const line = nonBlankLines(text)[index]?.line;
    add(slot, line === undefined ? message : `Dòng ${line}: ${message}`);
  };
  const within = (list: unknown[], raw: string | undefined): boolean =>
    raw !== undefined && /^\d+$/.test(raw) && Number(raw) < list.length;

  for (const [path, message] of Object.entries(fields)) {
    const parts = path.split(".");
    if (parts[0] === "content") parts.shift();
    const [head, second, third, fourth] = parts;

    if (parts.length === 1 && (head === "summary" || head === "language")) {
      add(head, message);
    } else if (parts.length === 2 && head in LIST_FIELDS) {
      addLine(head, LIST_FIELDS[head](form), Number(second), message);
    } else if (head === "voice" && parts.length === 2 && (second === "description" || second === "pronouns")) {
      add(`voice.${second}`, message);
    } else if (head === "voice" && parts.length === 3 && VOICE_LISTS.some((name) => name === second)) {
      const name = second as (typeof VOICE_LISTS)[number];
      addLine(`voice.${name}`, form.voice[name], Number(third), message);
    } else if (head === "audiences" && within(form.audiences, second) && parts.length === 3 && third === "description") {
      add(`audiences.${second}.description`, message);
    } else if (head === "audiences" && within(form.audiences, second) && parts.length === 4 && (third === "pains" || third === "desires")) {
      addLine(`audiences.${second}.${third}`, form.audiences[Number(second)][third], Number(fourth), message);
    } else if (head === "personality" && within(form.personality, second) && parts.length === 3 && (third === "adjective" || third === "explanation")) {
      add(`personality.${second}.${third}`, message);
    } else if (head === "colors" && within(form.colors, second) && parts.length === 3 && (third === "hex" || third === "role")) {
      add(`colors.${second}.${third}`, message);
    } else {
      placed.loose.push(message);
    }
  }
  return placed;
}

export function ProfileEditor() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const profile = useQuery(profileQuery(id));

  const [editor, setEditor] = useState<Editor | null>(() => {
    if (profile.data === undefined) return null;
    const base = baseOf(profile.data);
    return { form: base.form, base };
  });
  const [conflict, setConflict] = useState(false);
  const [errors, setErrors] = useState<Placed>(NO_ERRORS);
  const [failure, setFailure] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  // A ref, not busy: the state lags one render, so a double click would send two requests.
  const busyRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const failureRef = useRef<HTMLParagraphElement>(null);
  // Set when a request fails; the next render moves focus to what went wrong.
  const focusRequest = useRef(false);

  const state = profile.data;
  const archived = Boolean(product.data?.archived_at);
  const locked = archived || busy;
  const dirty = editor !== null && contentKey(editor.form) !== contentKey(editor.base.form);
  const hasDraft = state?.draft != null;
  const active = state?.active ?? null;
  const canApply = hasDraft && !dirty && !locked;
  const canCompare = active !== null && (hasDraft || dirty);
  const blocker = useBlocker(dirty);

  // Fresh data from the server replaces the text only when nothing is unsaved; otherwise the text and its base stay.
  useEffect(() => {
    if (profile.data === undefined) return;
    const next = baseOf(profile.data);
    setEditor((prev) => {
      if (prev === null) return { form: next.form, base: next };
      if (contentKey(prev.form) !== contentKey(prev.base.form)) return prev;
      if (prev.base.revision === next.revision && contentKey(prev.base.form) === contentKey(next.form)) return prev;
      return { form: next.form, base: next };
    });
  }, [profile.data]);

  useEffect(() => {
    if (!dirty) setConflict(false);
  }, [dirty]);

  useEffect(() => {
    if (!focusRequest.current) return;
    focusRequest.current = false;
    if (conflict) {
      noticeRef.current?.focus();
      return;
    }
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (first) {
      first.focus();
      first.scrollIntoView({ block: "center" });
      return;
    }
    failureRef.current?.focus();
    failureRef.current?.scrollIntoView({ block: "center" });
  });

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (blocker.state === "blocked" && !dialog.open) dialog.showModal();
    if (blocker.state !== "blocked" && dialog.open) dialog.close();
  }, [blocker.state]);

  function stay() {
    if (blocker.state === "blocked") blocker.reset();
  }

  function leave() {
    if (blocker.state === "blocked") blocker.proceed();
  }

  // Holds busyRef until the caller's task ends, including the fresh data it waits for.
  async function run(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function refresh() {
    return queryClient.invalidateQueries({ queryKey: ["product", id, "profile"] });
  }

  function edit(change: (form: ProfileForm) => ProfileForm) {
    setEditor((prev) => (prev === null ? prev : { ...prev, form: change(prev.form) }));
  }

  // Removing a row clears the errors of its group, because the server's row numbers no longer match.
  function clearGroup(prefix: string) {
    setErrors((prev) => ({
      slots: Object.fromEntries(Object.entries(prev.slots).filter(([key]) => !key.startsWith(prefix))),
      loose: prev.loose,
    }));
  }

  function showSaveError(error: unknown, form: ProfileForm) {
    focusRequest.current = true;
    if (error instanceof ApiError && error.code === "draft_conflict") {
      setConflict(true);
      setErrors(NO_ERRORS);
      setFailure(null);
      return;
    }
    const split = splitError(error);
    if (Object.keys(split.fields).length > 0) {
      setErrors(placeErrors(split.fields, form));
      setFailure(null);
      return;
    }
    setErrors(NO_ERRORS);
    setFailure(split.message);
  }

  function save(event?: FormEvent) {
    event?.preventDefault();
    if (editor === null || !dirty || locked) return;
    const snapshot = editor;
    void run(async () => {
      try {
        const saved = await unwrap(
          api.PUT("/api/products/{product_id}/profile/draft", {
            params: { path: { product_id: id } },
            body: { content: toContent(snapshot.form), revision: snapshot.base.revision },
          }),
        );
        setEditor((prev) => (prev === null ? prev : { form: prev.form, base: { revision: saved.revision, form: snapshot.form } }));
        setConflict(false);
        setErrors(NO_ERRORS);
        setFailure(null);
        await refresh();
      } catch (error) {
        showSaveError(error, snapshot.form);
      }
    });
  }

  function apply() {
    if (editor === null || !canApply) return;
    const snapshot = editor.form;
    const revision = editor.base.revision;
    void run(async () => {
      try {
        const applied = await unwrap(
          api.POST("/api/products/{product_id}/profile/draft/apply", {
            params: { path: { product_id: id } },
            body: { revision },
          }),
        );
        setEditor((prev) => (prev === null ? prev : { form: prev.form, base: { revision: 0, form: fromContent(applied.content) } }));
        setConflict(false);
        setErrors(NO_ERRORS);
        setFailure(null);
        await refresh();
      } catch (error) {
        focusRequest.current = true;
        if (error instanceof ApiError && error.code === "profile_incomplete") {
          setErrors(NO_ERRORS);
          setFailure(missingMessage(missingOf(error)));
        } else {
          showSaveError(error, snapshot);
        }
      }
    });
  }

  function discard() {
    if (editor === null || !hasDraft || locked) return;
    const revision = editor.base.revision;
    const next = baseOf({ draft: null, active });
    void run(async () => {
      try {
        await unwrap(
          api.DELETE("/api/products/{product_id}/profile/draft", {
            params: { path: { product_id: id }, query: { revision } },
          }),
        );
        setEditor({ form: next.form, base: next });
        setAsking(false);
        setConflict(false);
        setErrors(NO_ERRORS);
        setFailure(null);
        await refresh();
      } catch (error) {
        focusRequest.current = true;
        if (error instanceof ApiError && error.code === "draft_conflict") {
          setFailure(DISCARD_CONFLICT);
          await refresh();
        } else {
          setFailure(messageOf(error));
        }
      }
    });
  }

  // Tải bản mới: the user chose to replace the text, so the text changes once the server's copy arrives.
  function loadLatest() {
    void run(async () => {
      const fresh = await profile.refetch();
      if (fresh.data === undefined) {
        focusRequest.current = true;
        setFailure(messageOf(fresh.error));
        return;
      }
      const next = baseOf(fresh.data);
      setEditor({ form: next.form, base: next });
      setConflict(false);
      setErrors(NO_ERRORS);
      setFailure(null);
    });
  }

  // Ghi đè: read the current revision first, then save what is on screen over it.
  function overwrite() {
    if (editor === null || locked) return;
    const snapshot = editor.form;
    void run(async () => {
      const fresh = await profile.refetch();
      if (fresh.data === undefined) {
        focusRequest.current = true;
        setFailure(messageOf(fresh.error));
        return;
      }
      try {
        const saved = await unwrap(
          api.PUT("/api/products/{product_id}/profile/draft", {
            params: { path: { product_id: id } },
            body: { content: toContent(snapshot), revision: fresh.data.draft?.revision ?? 0 },
          }),
        );
        setEditor((prev) => (prev === null ? prev : { form: prev.form, base: { revision: saved.revision, form: snapshot } }));
        setConflict(false);
        setErrors(NO_ERRORS);
        setFailure(null);
        await refresh();
      } catch (error) {
        showSaveError(error, snapshot);
      }
    });
  }

  if (profile.isError && profile.data === undefined) {
    return <LoadError message={messageOf(profile.error)} onRetry={() => void profile.refetch()} />;
  }
  if (editor === null) {
    return <p role="status">Đang tải hồ sơ…</p>;
  }

  const form = editor.form;
  const placed = errors;
  const errorOf = (slot: string): string | undefined => placed.slots[slot]?.join(" ");
  const lock = { disabled: archived, readOnly: busy };
  const needsConfirmation = form.needs_confirmation.trim() !== "";

  const onScreen = describeFields(toContent(form));
  const before = active === null ? [] : describeFields(active.content);
  const rows = before
    .map((field, index) => ({ label: field.label, before: field.text, now: onScreen[index]?.text ?? "" }))
    .filter((row) => row.before !== row.now);

  const setAudience = (index: number, patch: Partial<AudienceForm>) =>
    edit((current) => ({
      ...current,
      audiences: current.audiences.map((audience, at) => (at === index ? { ...audience, ...patch } : audience)),
    }));
  const setTrait = (index: number, patch: Partial<TraitForm>) =>
    edit((current) => ({
      ...current,
      personality: current.personality.map((trait, at) => (at === index ? { ...trait, ...patch } : trait)),
    }));
  const setColor = (index: number, patch: Partial<ColorForm>) =>
    edit((current) => ({
      ...current,
      colors: current.colors.map((color, at) => (at === index ? { ...color, ...patch } : color)),
    }));
  const setVoice = (patch: Partial<VoiceForm>) => edit((current) => ({ ...current, voice: { ...current.voice, ...patch } }));

  return (
    <section className="profile-editor">
      <p className="profile-status">
        <span className="profile-label">{labelOf(state ?? { draft: null, active: null })}</span>
        {dirty && <span className="badge unsaved">Có thay đổi chưa lưu</span>}
      </p>

      {profile.isError && (
        <LoadError message={messageOf(profile.error)} onRetry={() => void profile.refetch()} />
      )}

      {conflict && (
        <div className="notice conflict" role="alert" tabIndex={-1} ref={noticeRef}>
          <p>Nháp đã thay đổi từ lúc bạn đọc.{dirty ? " Chữ bạn đang gõ vẫn còn ở đây." : ""}</p>
          <div className="actions">
            <button type="button" data-testid="profile-conflict-reload" disabled={locked} onClick={loadLatest}>
              Tải bản mới
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="profile-conflict-overwrite"
              disabled={locked}
              onClick={overwrite}
            >
              Ghi đè bằng bản của tôi
            </button>
          </div>
        </div>
      )}

      <form className="panel profile-form" noValidate onSubmit={save} ref={formRef}>
        <div className={needsConfirmation ? "confirm-box" : "confirm-box quiet"}>
          <FormField id="profile-needs-confirmation" label="Cần xác nhận" error={errorOf("needs_confirmation")}>
            {(control) => (
              <textarea
                {...control}
                {...lock}
                rows={3}
                data-testid="profile-needs-confirmation"
                value={form.needs_confirmation}
                onChange={(event) => edit((current) => ({ ...current, needs_confirmation: event.target.value }))}
              />
            )}
          </FormField>
          {needsConfirmation && <p className="hint">Claude không chắc các điều này. Kiểm tra trước khi áp dụng.</p>}
        </div>

        <FormField id="profile-summary" label="Tóm tắt" error={errorOf("summary")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={3}
              data-testid="profile-summary"
              value={form.summary}
              onChange={(event) => edit((current) => ({ ...current, summary: event.target.value }))}
            />
          )}
        </FormField>

        <h2>Đối tượng</h2>
        {form.audiences.map((audience, index) => (
          <div className="group" key={index}>
            <div className="group-head">
              <h3>Đối tượng {index + 1}</h3>
              <button
                type="button"
                className="secondary"
                data-testid="profile-audience-remove"
                disabled={locked}
                onClick={() => {
                  clearGroup("audiences.");
                  edit((current) => ({ ...current, audiences: current.audiences.filter((_, at) => at !== index) }));
                }}
              >
                Xóa
              </button>
            </div>
            <FormField id={`profile-audience-${index}-description`} label="Mô tả" error={errorOf(`audiences.${index}.description`)}>
              {(control) => (
                <textarea
                  {...control}
                  {...lock}
                  rows={2}
                  data-testid="profile-audience-description"
                  value={audience.description}
                  onChange={(event) => setAudience(index, { description: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`profile-audience-${index}-pains`} label="Nỗi đau (mỗi dòng một ý)" error={errorOf(`audiences.${index}.pains`)}>
              {(control) => (
                <textarea
                  {...control}
                  {...lock}
                  rows={3}
                  data-testid="profile-audience-pains"
                  value={audience.pains}
                  onChange={(event) => setAudience(index, { pains: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`profile-audience-${index}-desires`} label="Mong muốn (mỗi dòng một ý)" error={errorOf(`audiences.${index}.desires`)}>
              {(control) => (
                <textarea
                  {...control}
                  {...lock}
                  rows={3}
                  data-testid="profile-audience-desires"
                  value={audience.desires}
                  onChange={(event) => setAudience(index, { desires: event.target.value })}
                />
              )}
            </FormField>
          </div>
        ))}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            data-testid="profile-audience-add"
            disabled={locked || form.audiences.length >= MAX_AUDIENCES}
            onClick={() =>
              edit((current) =>
                current.audiences.length >= MAX_AUDIENCES
                  ? current
                  : { ...current, audiences: [...current.audiences, { description: "", pains: "", desires: "" }] },
              )
            }
          >
            Thêm đối tượng
          </button>
        </div>

        <FormField id="profile-differentiators" label="Điểm khác biệt (mỗi dòng một ý)" error={errorOf("differentiators")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={3}
              data-testid="profile-differentiators"
              value={form.differentiators}
              onChange={(event) => edit((current) => ({ ...current, differentiators: event.target.value }))}
            />
          )}
        </FormField>

        <h2>Tính cách</h2>
        {form.personality.map((trait, index) => (
          <div className="row" key={index}>
            <FormField id={`profile-trait-${index}-adjective`} label="Tính từ" error={errorOf(`personality.${index}.adjective`)}>
              {(control) => (
                <input
                  {...control}
                  {...lock}
                  type="text"
                  data-testid="profile-trait-adjective"
                  value={trait.adjective}
                  onChange={(event) => setTrait(index, { adjective: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`profile-trait-${index}-explanation`} label="Giải thích" error={errorOf(`personality.${index}.explanation`)}>
              {(control) => (
                <input
                  {...control}
                  {...lock}
                  type="text"
                  data-testid="profile-trait-explanation"
                  value={trait.explanation}
                  onChange={(event) => setTrait(index, { explanation: event.target.value })}
                />
              )}
            </FormField>
            <button
              type="button"
              className="secondary"
              data-testid="profile-trait-remove"
              disabled={locked}
              onClick={() => {
                clearGroup("personality.");
                edit((current) => ({ ...current, personality: current.personality.filter((_, at) => at !== index) }));
              }}
            >
              Xóa
            </button>
          </div>
        ))}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            data-testid="profile-personality-add"
            disabled={locked || form.personality.length >= MAX_PERSONALITY}
            onClick={() =>
              edit((current) =>
                current.personality.length >= MAX_PERSONALITY
                  ? current
                  : { ...current, personality: [...current.personality, { adjective: "", explanation: "" }] },
              )
            }
          >
            Thêm tính cách
          </button>
        </div>

        <h2>Giọng văn</h2>
        <FormField id="profile-voice-description" label="Mô tả" error={errorOf("voice.description")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={2}
              data-testid="profile-voice-description"
              value={form.voice.description}
              onChange={(event) => setVoice({ description: event.target.value })}
            />
          )}
        </FormField>
        <FormField id="profile-voice-pronouns" label="Cách xưng hô" error={errorOf("voice.pronouns")}>
          {(control) => (
            <input
              {...control}
              {...lock}
              type="text"
              data-testid="profile-voice-pronouns"
              value={form.voice.pronouns}
              onChange={(event) => setVoice({ pronouns: event.target.value })}
            />
          )}
        </FormField>
        <FormField id="profile-voice-do" label="Nên dùng (mỗi dòng một ý)" error={errorOf("voice.do")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={2}
              data-testid="profile-voice-do"
              value={form.voice.do}
              onChange={(event) => setVoice({ do: event.target.value })}
            />
          )}
        </FormField>
        <FormField id="profile-voice-dont" label="Không dùng (mỗi dòng một ý)" error={errorOf("voice.dont")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={2}
              data-testid="profile-voice-dont"
              value={form.voice.dont}
              onChange={(event) => setVoice({ dont: event.target.value })}
            />
          )}
        </FormField>
        <FormField id="profile-voice-samples" label="Câu mẫu (mỗi dòng một câu)" error={errorOf("voice.samples")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={2}
              data-testid="profile-voice-samples"
              value={form.voice.samples}
              onChange={(event) => setVoice({ samples: event.target.value })}
            />
          )}
        </FormField>

        <h2>Màu sắc</h2>
        {form.colors.map((color, index) => (
          <div className="row color-row" key={index}>
            <FormField id={`profile-color-${index}-hex`} label="Mã màu" error={errorOf(`colors.${index}.hex`)}>
              {(control) => (
                <input
                  {...control}
                  {...lock}
                  type="text"
                  data-testid="profile-color-hex"
                  value={color.hex}
                  onChange={(event) => setColor(index, { hex: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`profile-color-${index}-role`} label="Vai trò" error={errorOf(`colors.${index}.role`)}>
              {(control) => (
                <select
                  {...control}
                  disabled={locked}
                  data-testid="profile-color-role"
                  value={color.role}
                  onChange={(event) => setColor(index, { role: event.target.value as ColorForm["role"] })}
                >
                  {(Object.keys(ROLE_LABELS) as ColorForm["role"][]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            {VALID_HEX.test(color.hex.trim()) && (
              <span className="color-swatch" style={{ background: color.hex.trim() }} aria-hidden="true" />
            )}
            <button
              type="button"
              className="secondary"
              data-testid="profile-color-remove"
              disabled={locked}
              onClick={() => {
                clearGroup("colors.");
                edit((current) => ({ ...current, colors: current.colors.filter((_, at) => at !== index) }));
              }}
            >
              Xóa
            </button>
          </div>
        ))}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            data-testid="profile-color-add"
            disabled={locked || form.colors.length >= MAX_COLORS}
            onClick={() =>
              edit((current) =>
                current.colors.length >= MAX_COLORS
                  ? current
                  : { ...current, colors: [...current.colors, { hex: "", role: "primary" }] },
              )
            }
          >
            Thêm màu
          </button>
        </div>

        <FormField id="profile-language" label="Ngôn ngữ" error={errorOf("language")}>
          {(control) => (
            <input
              {...control}
              {...lock}
              type="text"
              data-testid="profile-language"
              value={form.language}
              onChange={(event) => edit((current) => ({ ...current, language: event.target.value }))}
            />
          )}
        </FormField>
        <FormField id="profile-prohibitions" label="Điều cấm (mỗi dòng một ý)" error={errorOf("prohibitions")}>
          {(control) => (
            <textarea
              {...control}
              {...lock}
              rows={3}
              data-testid="profile-prohibitions"
              value={form.prohibitions}
              onChange={(event) => edit((current) => ({ ...current, prohibitions: event.target.value }))}
            />
          )}
        </FormField>

        <div className="actions profile-actions">
          {failure && (
            <p role="alert" tabIndex={-1} ref={failureRef}>
              {failure}
            </p>
          )}
          {placed.loose.map((message) => (
            <p role="alert" key={message}>
              {message}
            </p>
          ))}
          {dirty && hasDraft && <p className="hint">Lưu nháp trước khi áp dụng.</p>}
          <button type="submit" data-testid="profile-save-draft" disabled={!dirty || locked}>
            Lưu nháp
          </button>
          <button type="button" data-testid="profile-apply" disabled={!canApply} onClick={apply}>
            Áp dụng
          </button>
          {hasDraft && (
            <button
              type="button"
              className="secondary"
              data-testid="profile-discard-open"
              disabled={locked}
              onClick={() => setAsking(true)}
            >
              Bỏ nháp
            </button>
          )}
          {canCompare && (
            <button
              type="button"
              className="secondary"
              data-testid="profile-compare-toggle"
              aria-pressed={comparing}
              onClick={() => setComparing((open) => !open)}
            >
              So với bản đang dùng
            </button>
          )}
        </div>
      </form>

      {asking && (
        <div className="panel confirm-discard">
          <p>{dirty ? "Bỏ nháp đang có? Chữ chưa lưu cũng sẽ mất." : "Bỏ nháp đang có? Nội dung nháp sẽ mất."}</p>
          <div className="actions">
            <button
              type="button"
              className="secondary"
              data-testid="profile-discard-cancel"
              disabled={locked}
              onClick={() => setAsking(false)}
            >
              Hủy
            </button>
            <button type="button" data-testid="profile-discard-confirm" disabled={locked} onClick={discard}>
              Xác nhận
            </button>
          </div>
        </div>
      )}

      {comparing && canCompare && (
        <section className="compare">
          <h2>So với bản đang dùng</h2>
          {rows.length === 0 ? (
            <p>Không có khác biệt so với bản đang dùng.</p>
          ) : (
            <table className="compare-table">
              <thead>
                <tr>
                  <th scope="col">Trường</th>
                  <th scope="col">Bản đang dùng</th>
                  <th scope="col">Trên màn hình</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td className="multiline">{row.before}</td>
                    <td className="multiline">{row.now}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      <dialog
        ref={dialogRef}
        className="leave-dialog"
        aria-labelledby="leave-title"
        onCancel={(event) => {
          event.preventDefault();
          stay();
        }}
      >
        <h2 id="leave-title">Rời trang khi chưa lưu?</h2>
        <p>Chữ bạn vừa gõ chưa được lưu. Nếu rời đi bây giờ, chữ đó sẽ mất.</p>
        <div className="actions">
          <button type="button" className="secondary" data-testid="leave-stay" onClick={stay}>
            Ở lại
          </button>
          <button type="button" data-testid="leave-discard" onClick={leave}>
            Bỏ thay đổi
          </button>
        </div>
      </dialog>
    </section>
  );
}
