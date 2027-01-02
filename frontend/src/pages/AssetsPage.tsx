import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useBlocker, useParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import { productQuery } from "./ProductPage";

type AssetOut = components["schemas"]["AssetOut"];
type Body = components["schemas"]["Body_uploadAsset"];
type TypeFilter = "all" | "image" | "video";

const ACCEPT = ".jpg,.jpeg,.png,.webp,.mp4,.mov";
const FIELD_ORDER = ["tags"];
const ARCHIVED_PRODUCT = "Sản phẩm đã lưu trữ, khôi phục trước khi tải lên hoặc sửa tài nguyên.";
const EMPTY_ACTIVE = "Chưa có tài nguyên nào. Tải ảnh hoặc video lên để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có tài nguyên nào được lưu trữ.";
const EMPTY_FILTERED = "Không có tài nguyên nào khớp bộ lọc.";
const TYPE_LABELS: Record<TypeFilter, string> = { all: "Tất cả", image: "Ảnh", video: "Video" };

interface Upload {
  key: number;
  file: File;
  status: "waiting" | "sending" | "done" | "error";
  message: string;
}

const STATUS_TEXT: Record<Upload["status"], string> = {
  waiting: "Đang chờ",
  sending: "Đang tải lên",
  done: "Đã tải lên",
  error: "",
};

// openapi-fetch types the file as a string; the serializer sends the real FormData, so the browser sets the boundary.
function uploadRequest(file: File): { body: Body; bodySerializer: () => FormData } {
  const form = new FormData();
  form.append("file", file);
  return { body: { file: file as unknown as string }, bodySerializer: () => form };
}

function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${value.toLocaleString("vi-VN", { maximumFractionDigits: digits })} ${units[unit]}`;
}

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
}

export function AssetsPage() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const [showArchived, setShowArchived] = useState(false);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [tagInput, setTagInput] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTags, setEditTags] = useState("");
  const nextKey = useRef(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  // The batch being sent. Leaving the page aborts it, so files still waiting never reach the library.
  const batch = useRef<AbortController | null>(null);

  useEffect(() => () => batch.current?.abort(), []);

  const assets = useQuery({
    queryKey: ["product", id, "assets", showArchived ? "archived" : "active", typeFilter, tagFilter],
    queryFn: () =>
      unwrap(
        api.GET("/api/products/{product_id}/assets", {
          params: {
            path: { product_id: id },
            query: {
              archived: showArchived,
              type: typeFilter === "all" ? undefined : typeFilter,
              tag: tagFilter === "" ? undefined : tagFilter,
            },
          },
        }),
      ),
  });

  const uploading = uploads.some((upload) => upload.status === "waiting" || upload.status === "sending");
  const blocker = useBlocker(uploading);

  useEffect(() => {
    if (!uploading) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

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

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["product", id, "assets"] });

  function setStatus(key: number, status: Upload["status"], message = "") {
    setUploads((prev) => prev.map((upload) => (upload.key === key ? { ...upload, status, message } : upload)));
  }

  // One file after another, so each line reports on its own and one failure does not stop the rest.
  async function uploadAll(items: Upload[], signal: AbortSignal) {
    for (const item of items) {
      if (signal.aborted) return;
      setStatus(item.key, "sending");
      try {
        await unwrap(
          api.POST("/api/products/{product_id}/assets", {
            params: { path: { product_id: id } },
            signal,
            ...uploadRequest(item.file),
          }),
        );
        setStatus(item.key, "done");
        void refresh();
      } catch (error) {
        if (signal.aborted) return;
        setStatus(item.key, "error", messageOf(error));
      }
    }
  }

  function pickFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const items: Upload[] = picked.map((file) => ({
      key: (nextKey.current += 1),
      file,
      status: "waiting",
      message: "",
    }));
    setUploads((prev) => [...prev, ...items]);
    const controller = new AbortController();
    batch.current = controller;
    void uploadAll(items, controller.signal);
  }

  function clearFinished() {
    setUploads((prev) => prev.filter((upload) => upload.status === "waiting" || upload.status === "sending"));
  }

  const archive = useMutation({
    mutationFn: (assetId: number) =>
      unwrap(api.POST("/api/assets/{asset_id}/archive", { params: { path: { asset_id: assetId } } })),
    onSuccess: refresh,
  });

  const restore = useMutation({
    mutationFn: (assetId: number) =>
      unwrap(api.POST("/api/assets/{asset_id}/restore", { params: { path: { asset_id: assetId } } })),
    onSuccess: refresh,
  });

  const saveTags = useMutation({
    mutationFn: ({ assetId, tags }: { assetId: number; tags: string[] }) =>
      unwrap(api.PATCH("/api/assets/{asset_id}", { params: { path: { asset_id: assetId } }, body: { tags } })),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
    },
    onError: (error) => focusFirstError("asset-edit", FIELD_ORDER, error),
  });

  if (product.data === undefined) return null;
  const productArchived = product.data.archived_at !== null;
  const tagFailure = saveTags.isError ? splitError(saveTags.error) : null;
  const tagFields: FieldErrors = tagFailure?.fields ?? {};
  const finished = uploads.some((upload) => upload.status === "done" || upload.status === "error");

  function openTags(asset: AssetOut) {
    saveTags.reset();
    setEditTags(asset.tags.join(", "));
    setEditingId(asset.id);
  }

  function submitTags(event: FormEvent, asset: AssetOut) {
    event.preventDefault();
    if (saveTags.isPending) return;
    const tags = parseTags(editTags);
    if (tags.join("\n") === asset.tags.join("\n")) {
      setEditingId(null);
      return;
    }
    saveTags.mutate({ assetId: asset.id, tags });
  }

  function applyTagFilter(event: FormEvent) {
    event.preventDefault();
    setTagFilter(tagInput.trim());
  }

  const emptyText = (() => {
    if (showArchived) return EMPTY_ARCHIVED;
    return typeFilter === "all" && tagFilter === "" ? EMPTY_ACTIVE : EMPTY_FILTERED;
  })();

  return (
    <section className="assets-tab">
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}

      <div className="panel upload-panel">
        <FormField id="asset-upload-input" label="Tải ảnh hoặc video lên">
          {(control) => (
            <input
              {...control}
              type="file"
              multiple
              accept={ACCEPT}
              data-testid="asset-upload-input"
              disabled={uploading || productArchived}
              onChange={pickFiles}
            />
          )}
        </FormField>
        <p className="label">JPG, PNG, WebP (tối đa 30 MB), MP4 hoặc MOV (tối đa 2 GB).</p>
        {uploads.length > 0 && (
          <>
            <ul className="upload-lines">
              {uploads.map((upload) => (
                <li key={upload.key} className={`upload-line ${upload.status}`}>
                  <span className="wrap">{upload.file.name}</span>
                  <span className={upload.status === "error" ? "field-error" : undefined}>
                    {upload.status === "error" ? upload.message : STATUS_TEXT[upload.status]}
                  </span>
                </li>
              ))}
            </ul>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                data-testid="asset-upload-close"
                disabled={!finished}
                onClick={clearFinished}
              >
                Đóng
              </button>
            </div>
          </>
        )}
      </div>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Lọc theo loại">
          <button
            type="button"
            aria-pressed={typeFilter === "all"}
            data-testid="asset-filter-all"
            onClick={() => setTypeFilter("all")}
          >
            {TYPE_LABELS.all}
          </button>
          <button
            type="button"
            aria-pressed={typeFilter === "image"}
            data-testid="asset-filter-image"
            onClick={() => setTypeFilter("image")}
          >
            {TYPE_LABELS.image}
          </button>
          <button
            type="button"
            aria-pressed={typeFilter === "video"}
            data-testid="asset-filter-video"
            onClick={() => setTypeFilter("video")}
          >
            {TYPE_LABELS.video}
          </button>
        </div>
        <form className="tag-filter" noValidate onSubmit={applyTagFilter}>
          <FormField id="asset-filter-tag" label="Lọc theo thẻ">
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="asset-filter-tag"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value)}
              />
            )}
          </FormField>
          <button type="submit" className="secondary" data-testid="asset-filter-tag-apply">
            Lọc
          </button>
        </form>
        <button
          type="button"
          className="secondary"
          data-testid="asset-archived-toggle"
          aria-pressed={showArchived}
          onClick={() => setShowArchived(!showArchived)}
        >
          {showArchived ? "Xem mục đang dùng" : "Xem mục đã lưu trữ"}
        </button>
      </div>

      {assets.isError && assets.data !== undefined && (
        <LoadError message={messageOf(assets.error)} onRetry={() => void assets.refetch()} />
      )}
      {archive.isError || restore.isError ? <p role="alert">{messageOf(archive.error ?? restore.error)}</p> : null}
      {assets.isPending ? (
        <p role="status">Đang tải tài nguyên…</p>
      ) : assets.data === undefined ? (
        <LoadError message={messageOf(assets.error)} onRetry={() => void assets.refetch()} />
      ) : assets.data.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ul className="asset-grid">
          {assets.data.map((asset) => {
            const isArchived = asset.archived_at !== null;
            const src = `/api/assets/${asset.id}/file`;
            return (
              <li key={asset.id} className="asset-card">
                {asset.type === "image" ? (
                  <img className="asset-media" src={src} alt={asset.original_name} loading="lazy" />
                ) : (
                  <video className="asset-media" src={src} controls preload="metadata" />
                )}
                <div className="asset-info">
                  <strong className="wrap">{asset.original_name}</strong>
                  <p className="label">
                    {[
                      formatSize(asset.size_bytes),
                      `${asset.width} × ${asset.height} px`,
                      asset.duration_ms === null ? null : formatDuration(asset.duration_ms),
                    ]
                      .filter((part) => part !== null)
                      .join(" · ")}
                  </p>
                  {isArchived && <span className="badge">Đã lưu trữ</span>}
                  {editingId === asset.id ? (
                    <form className="inline-form" noValidate onSubmit={(event) => submitTags(event, asset)}>
                      <FormField id="asset-edit-tags" label="Thẻ (cách nhau bằng dấu phẩy)" error={tagFields.tags}>
                        {(control) => (
                          <input
                            {...control}
                            type="text"
                            data-testid="asset-edit-tags"
                            readOnly={saveTags.isPending}
                            value={editTags}
                            onChange={(event) => setEditTags(event.target.value)}
                          />
                        )}
                      </FormField>
                      <div className="actions">
                        {tagFailure?.message && <p role="alert">{tagFailure.message}</p>}
                        <button type="submit" data-testid="asset-edit-save" disabled={saveTags.isPending}>
                          Lưu thẻ
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          data-testid="asset-edit-cancel"
                          disabled={saveTags.isPending}
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p>{asset.tags.length > 0 ? asset.tags.join(", ") : "Chưa có thẻ"}</p>
                      <div className="actions">
                        <button
                          type="button"
                          className="secondary"
                          data-testid="asset-edit-open"
                          disabled={productArchived || isArchived}
                          onClick={() => openTags(asset)}
                        >
                          Sửa thẻ
                        </button>
                        {isArchived ? (
                          <button
                            type="button"
                            data-testid="asset-row-restore"
                            disabled={productArchived || restore.isPending}
                            onClick={() => restore.mutate(asset.id)}
                          >
                            Khôi phục
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="secondary"
                            data-testid="asset-row-archive"
                            disabled={productArchived || archive.isPending}
                            onClick={() => archive.mutate(asset.id)}
                          >
                            Lưu trữ
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={dialogRef}
        className="leave-dialog"
        aria-labelledby="asset-leave-title"
        onCancel={(event) => {
          event.preventDefault();
          stay();
        }}
      >
        <h2 id="asset-leave-title">Rời trang khi còn file đang tải lên?</h2>
        <p>Các file chưa tải xong sẽ bị hủy nếu bạn rời trang bây giờ.</p>
        <div className="actions">
          <button type="button" className="secondary" data-testid="asset-leave-stay" onClick={stay}>
            Ở lại
          </button>
          <button type="button" data-testid="asset-leave-discard" onClick={leave}>
            Rời trang
          </button>
        </div>
      </dialog>
    </section>
  );
}
