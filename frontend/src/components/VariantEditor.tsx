import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiError, api, messageOf, unwrap } from "../api/client";
import { splitError } from "./FormField";
import { LoadError } from "./LoadError";
import type { components } from "../api/schema";
import { AssetPicker } from "./AssetPicker";
import { VariantAssets } from "./VariantAssets";
import { VariantConflict } from "./VariantConflict";
import { VariantHooks } from "./VariantHooks";
import { VariantHistory } from "./VariantHistory";
import {
  KIND_LABELS,
  MAX_HOOKS,
  countOf,
  formOf,
  hookIndexFor,
  isChanged,
  missingWords,
  rowErrors,
  sentHookRows,
  previewOf,
  toggleAsset,
  updateOf,
  type PostKind,
  type VariantForm,
} from "./variantForm";

type VariantOut = components["schemas"]["VariantOut"];
type AssetOut = components["schemas"]["AssetOut"];
type RevisionOut = components["schemas"]["RevisionOut"];
type SimilarOut = components["schemas"]["SimilarOut"];

export function similarQuery(variantId: number) {
  return {
    queryKey: ["variant", variantId, "similar"],
    queryFn: () => unwrap(api.GET("/api/variants/{variant_id}/similar", { params: { path: { variant_id: variantId } } })),
  };
}

interface Base {
  form: VariantForm;
  revision: number;
  approved: boolean;
}

interface VariantEditorProps {
  productId: number;
  postId: number;
  variantId: number;
  // The latest variant from the server; the last one seen when it is gone.
  variant: VariantOut;
  gone: boolean;
  locked: boolean;
  // Undefined while the product's assets load; the picker shows the state.
  activeAssets: AssetOut[] | undefined;
  assetsError: unknown;
  onRetryAssets: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onRemoved: (variantId: number) => void;
}

const GONE_TEXT = "Bản này không còn nữa. Chữ của bạn vẫn còn đây để chép lại.";
const APPROVED_TEXT = "Bản này đã được duyệt nên không sửa được. Bấm Bỏ duyệt nếu muốn sửa.";
const FULL_HOOKS = `Đã đủ ${MAX_HOOKS} câu mở đầu, hãy bỏ bớt trước khi dùng lại.`;

export function VariantEditor({
  productId,
  postId,
  variantId,
  variant,
  gone,
  locked,
  activeAssets,
  assetsError,
  onRetryAssets,
  onDirtyChange,
  onRemoved,
}: VariantEditorProps) {
  const queryClient = useQueryClient();
  const similar = useQuery(similarQuery(variantId));
  const [base, setBase] = useState<Base>(() => ({
    form: formOf(variant),
    revision: variant.revision,
    approved: variant.status === "approved",
  }));
  const [form, setForm] = useState<VariantForm>(() => formOf(variant));
  const [conflict, setConflict] = useState<VariantOut | null>(null);
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const [hookNotice, setHookNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  // A ref, not busy: the state lags one render, so a double click would send two requests.
  const busyRef = useRef(false);
  const removeDialog = useRef<HTMLDialogElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  const changed = isChanged(form, base.form);
  const approved = base.approved;
  const readOnly = approved || locked || gone || busy;
  const missing = changed ? [] : variant.missing;
  const canSave = changed && !locked && !gone && !approved && !busy && !(conflict && conflict.status === "approved");

  // Fresh data with a newer revision: silent when nothing is typed, otherwise the typed text stays and a conflict is shown.
  useEffect(() => {
    if (variant.revision <= base.revision) return;
    if (changed) {
      setConflict(variant);
      return;
    }
    setBase({ form: formOf(variant), revision: variant.revision, approved: variant.status === "approved" });
    setForm(formOf(variant));
    setConflict(null);
    setStale(false);
  }, [variant, base, changed]);

  useEffect(() => {
    onDirtyChange(changed);
  }, [changed, onDirtyChange]);

  // The copy note is for the text it copied: a new status or text clears it.
  useEffect(() => {
    setCopied(false);
  }, [variant.status, variant.text]);

  // A refused save puts the cursor on the first field in error, in page order.
  useEffect(() => {
    if (Object.keys(fieldErrors).length === 0) return;
    const root = rootRef.current;
    if (root === null) return;
    const first = root.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = first ?? (fieldErrors.asset_ids ? root.querySelector<HTMLElement>('[data-testid="asset-picker-open"]') : null);
    target?.focus();
  }, [fieldErrors]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    if (fallbackText !== null) fallbackRef.current?.select();
  }, [fallbackText]);

  useEffect(() => {
    const dialog = removeDialog.current;
    if (dialog === null) return;
    if (removing && !dialog.open) dialog.showModal();
    if (!removing && dialog.open) dialog.close();
  }, [removing]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["product", productId, "posts"] });
    await queryClient.invalidateQueries({ queryKey: ["variant", variantId] });
  }

  // Holds busyRef until the request and the refresh after it end.
  async function run(task: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function adopt(saved: VariantOut) {
    setCopied(false);
    setBase({ form: formOf(saved), revision: saved.revision, approved: saved.status === "approved" });
    setForm(formOf(saved));
    setConflict(null);
    setStale(false);
  }

  function save(revision: number = base.revision) {
    setFieldErrors({});
    void run(async () => {
      try {
        const saved = await unwrap(
          api.PUT("/api/variants/{variant_id}", {
            params: { path: { variant_id: variantId } },
            body: updateOf(form, revision),
          }),
        );
        adopt(saved);
        void similar.refetch();
      } catch (error) {
        if (error instanceof ApiError && error.code === "draft_conflict") {
          setStale(true);
          await refresh();
          return;
        }
        const split = splitError(error);
        if (Object.keys(split.fields).length > 0) setFieldErrors(rowErrors(split.fields, sentHookRows(form)));
        else setFailure(split.message);
      }
      await refresh();
    });
  }

  function approve() {
    void run(async () => {
      try {
        const approvedVariant = await unwrap(
          api.POST("/api/variants/{variant_id}/approve", {
            params: { path: { variant_id: variantId } },
            body: { revision: base.revision },
          }),
        );
        adopt(approvedVariant);
      } catch (error) {
        setFailure(messageOf(error));
      }
      await refresh();
    });
  }

  function unapprove() {
    void run(async () => {
      try {
        const draft = await unwrap(
          api.POST("/api/variants/{variant_id}/unapprove", {
            params: { path: { variant_id: variantId } },
            body: { revision: base.revision },
          }),
        );
        adopt(draft);
      } catch (error) {
        setFailure(messageOf(error));
      }
      await refresh();
    });
  }

  function remove() {
    void run(async () => {
      try {
        await unwrap(
          api.DELETE("/api/variants/{variant_id}", {
            params: { path: { variant_id: variantId }, query: { revision: base.revision } },
          }),
        );
        setRemoving(false);
        onRemoved(variantId);
        await refresh();
      } catch (error) {
        setFailure(messageOf(error));
        setRemoving(false);
        await refresh();
      }
    });
  }

  async function copyText() {
    const text = variant.text;
    try {
      await navigator.clipboard.writeText(text);
      setFailure(null);
      setCopied(true);
    } catch {
      setCopied(false);
      setFallbackText(text);
    }
  }

  // Dùng bản mới: the person clicked it, so the server's text replaces the typed one.
  function takeLatest() {
    if (conflict === null) return;
    adopt(conflict);
  }

  function edit(next: VariantForm) {
    setForm(next);
  }

  function reuse(revision: RevisionOut) {
    setHistoryOpen(false);
    let next: VariantForm = { ...form, body: revision.body };
    if (revision.chosen_hook === null) {
      next = { ...next, picked: null };
    } else {
      const found = hookIndexFor(next, revision.chosen_hook);
      if (found === null) {
        setHookNotice(FULL_HOOKS);
        return;
      }
      next = { ...found.form, picked: found.index };
    }
    setHookNotice(null);
    edit(next);
  }

  const words = missingWords(missing, form.type);
  const canApprove = !changed && !locked && !approved && !gone && !busy && missing.length === 0 && !conflict;
  const preview = previewOf(form);
  const assetById = new Map<number, AssetOut>([
    ...(activeAssets ?? []).map((asset) => [asset.id, asset] as const),
    ...variant.assets.map((asset) => [asset.id, asset] as const),
  ]);
  const assetNames = new Map<number, string>([...assetById].map(([id, asset]) => [id, asset.original_name] as const));

  return (
    <section ref={rootRef} className="variant-editor" aria-label={`Bản cho ${variant.fanpage.name}`}>
      {gone && <p className="notice conflict" role="alert">{GONE_TEXT}</p>}
      {approved && !gone && <p className="notice">{APPROVED_TEXT}</p>}
      {conflict && (
        <VariantConflict
          conflict={conflict}
          form={form}
          assetNames={assetNames}
          asking={asking}
          busy={busy}
          locked={locked}
          onAsk={() => setAsking(!asking)}
          onUseLatest={takeLatest}
          onKeepMine={() => save(conflict.revision)}
        />
      )}
      {stale && !conflict && <p className="notice conflict" role="alert">Bản này đã đổi từ lúc bạn mở. Hãy xem bản mới rồi lưu lại.</p>}

      <div className="field">
        <label htmlFor="variant-type">Loại bài</label>
        <select
          id="variant-type"
          data-testid="variant-type"
          aria-invalid={fieldErrors.type ? true : undefined}
          disabled={readOnly}
          value={form.type}
          onChange={(event) => edit({ ...form, type: event.target.value as PostKind })}
        >
          {(Object.keys(KIND_LABELS) as PostKind[]).map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
        {fieldErrors.type && (
          <p role="alert" className="field-error">
            {fieldErrors.type}
          </p>
        )}
      </div>

      <VariantHooks
        form={form}
        readOnly={readOnly}
        errors={fieldErrors}
        notice={hookNotice}
        onEdit={edit}
        onClearNotice={() => setHookNotice(null)}
      />

      <div className="field">
        <label htmlFor="variant-body">Thân bài</label>
        <textarea
          id="variant-body"
          data-testid="variant-body"
          aria-invalid={fieldErrors.body ? true : undefined}
          rows={6}
          readOnly={readOnly}
          value={form.body}
          onChange={(event) => edit({ ...form, body: event.target.value })}
        />
        {fieldErrors.body && (
          <p role="alert" className="field-error">
            {fieldErrors.body}
          </p>
        )}
      </div>

      <VariantAssets
        form={form}
        assetById={assetById}
        readOnly={readOnly}
        error={fieldErrors.asset_ids}
        onEdit={edit}
        onOpenPicker={() => setPickerOpen(true)}
      />

      <section className="preview">
        <h3>Xem trước</h3>
        <p className="multiline">{preview || "Chưa có chữ."}</p>
        <p className="label">{countOf(preview)} ký tự</p>
      </section>

      {similar.data !== undefined && similar.data.length > 0 && (
        <section className="similar-notice" role="status">
          <h3>Bài có chữ giống</h3>
          <ul>
            {similar.data.map((item: SimilarOut) => (
              <li key={item.variant_id}>
                <Link
                  to={`/products/${productId}/posts/${item.post_id}?ban=${item.variant_id}`}
                  data-testid="similar-link"
                >
                  {item.post_title}
                </Link>{" "}
                ({item.fanpage_name}, giống {item.percent}%){item.archived ? " (đã lưu trữ)" : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {failure && <p role="alert">{failure}</p>}

      <div className="actions variant-actions">
        {approved ? (
          <>
            <button type="button" className="secondary" data-testid="variant-unapprove" disabled={locked || busy || gone} onClick={unapprove}>
              Bỏ duyệt
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="variant-history-open"
              disabled={locked || busy || gone}
              onClick={() => setHistoryOpen(true)}
            >
              Lịch sử sửa
            </button>
            <button type="button" className="secondary" data-testid="variant-copy" disabled={busy} onClick={() => void copyText()}>
              Chép nội dung
            </button>
            {copied && <span role="status">Đã sao chép</span>}
          </>
        ) : (
          <>
            <button type="button" data-testid="variant-save" disabled={!canSave || busy} onClick={() => save()}>
              Lưu
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="variant-history-open"
              disabled={locked || busy || gone}
              onClick={() => setHistoryOpen(true)}
            >
              Lịch sử sửa
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="variant-remove-open"
              disabled={locked || busy || gone}
              onClick={() => setRemoving(true)}
            >
              Bỏ bản nháp
            </button>
          </>
        )}
      </div>
      {!approved && (
        <div className="approve-box">
          {changed && <p>Còn thay đổi chưa lưu. Bấm Lưu trước khi duyệt.</p>}
          {!changed && words.length > 0 && <p>Chưa duyệt được: {words.join("; ")}.</p>}
          <button type="button" data-testid="variant-approve" disabled={!canApprove} onClick={approve}>
            Duyệt
          </button>
        </div>
      )}
      {fallbackText !== null && (
        <div className="copy-fallback">
          <p>Không chép được tự động. Hãy chọn và chép chữ dưới đây.</p>
          <textarea ref={fallbackRef} readOnly rows={6} data-testid="variant-copy-text" value={fallbackText} />
        </div>
      )}

      <VariantHistory
        open={historyOpen}
        variantId={variantId}
        canReuse={!approved && !locked}
        onReuse={reuse}
        onClose={() => setHistoryOpen(false)}
      />
      <AssetPicker
        open={pickerOpen}
        assets={activeAssets}
        error={assetsError}
        onRetry={onRetryAssets}
        selected={form.assetIds}
        onToggle={(assetId) => edit(toggleAsset(form, assetId))}
        onClose={() => setPickerOpen(false)}
      />

      <dialog
        ref={removeDialog}
        className="leave-dialog"
        aria-labelledby="remove-title"
        onCancel={(event) => {
          event.preventDefault();
          setRemoving(false);
        }}
      >
        <h2 id="remove-title">Bỏ bản nháp này?</h2>
        <p>Chữ của bản này sẽ mất. Fanpage vẫn có thể được thêm bản mới sau.</p>
        <div className="actions">
          <button type="button" className="secondary" data-testid="variant-remove-cancel" onClick={() => setRemoving(false)}>
            Giữ lại
          </button>
          <button type="button" data-testid="variant-remove-submit" disabled={busy} onClick={remove}>
            Bỏ bản nháp
          </button>
        </div>
      </dialog>
    </section>
  );
}
