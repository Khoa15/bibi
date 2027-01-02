import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import { sourceText } from "../lib/source";
import { productQuery } from "./ProductPage";

type IdeaOut = components["schemas"]["IdeaOut"];
type IdeaUpdate = components["schemas"]["IdeaUpdate"];

const FIELD_ORDER = ["content", "url"];
const EMPTY_ACTIVE = "Chưa có ý tưởng nào. Bấm Thêm ý tưởng để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có ý tưởng nào được lưu trữ.";
const ARCHIVED_PRODUCT = "Sản phẩm đã lưu trữ, khôi phục trước khi thêm hoặc sửa ý tưởng.";

interface Draft {
  content: string;
  url: string;
}

const BLANK: Draft = { content: "", url: "" };

export function IdeasPage() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const product = useQuery(productQuery(id));
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(BLANK);

  const ideas = useQuery({
    queryKey: ["product", id, "ideas", showArchived ? "archived" : "active"],
    queryFn: () =>
      unwrap(
        api.GET("/api/products/{product_id}/ideas", {
          params: { path: { product_id: id }, query: { archived: showArchived } },
        }),
      ),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["product", id, "ideas"] });

  // A ref, not isPending: the state lags one render, so a double click would send two requests.
  const sending = useRef(false);
  const create = useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/products/{product_id}/ideas", { params: { path: { product_id: id } }, body: draft })),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      setDraft(BLANK);
      setCreating(false);
      void refresh();
    },
    onError: (error) => focusFirstError("idea-create", FIELD_ORDER, error),
  });

  const save = useMutation({
    mutationFn: ({ ideaId, body }: { ideaId: number; body: IdeaUpdate }) =>
      unwrap(api.PATCH("/api/ideas/{idea_id}", { params: { path: { idea_id: ideaId } }, body })),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
    },
    onError: (error) => focusFirstError("idea-edit", FIELD_ORDER, error),
  });

  const archive = useMutation({
    mutationFn: (ideaId: number) =>
      unwrap(api.POST("/api/ideas/{idea_id}/archive", { params: { path: { idea_id: ideaId } } })),
    onSuccess: refresh,
  });

  const restore = useMutation({
    mutationFn: (ideaId: number) =>
      unwrap(api.POST("/api/ideas/{idea_id}/restore", { params: { path: { idea_id: ideaId } } })),
    onSuccess: refresh,
  });

  if (product.data === undefined) return null;
  const productArchived = product.data.archived_at !== null;

  function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    create.mutate();
  }

  function cancelCreate() {
    create.reset();
    setDraft(BLANK);
    setCreating(false);
  }

  function openEdit(idea: IdeaOut) {
    save.reset();
    setEditDraft({ content: idea.content, url: idea.url ?? "" });
    setEditingId(idea.id);
  }

  function submitEdit(event: FormEvent, idea: IdeaOut) {
    event.preventDefault();
    if (save.isPending) return;
    const body: IdeaUpdate = {};
    if (editDraft.content !== idea.content) body.content = editDraft.content;
    if (editDraft.url !== (idea.url ?? "")) body.url = editDraft.url;
    if (Object.keys(body).length === 0) {
      setEditingId(null);
      return;
    }
    save.mutate({ ideaId: idea.id, body });
  }

  const createFailure = create.isError ? splitError(create.error) : null;
  const createFields: FieldErrors = createFailure?.fields ?? {};
  const editFailure = save.isError ? splitError(save.error) : null;
  const editFields: FieldErrors = editFailure?.fields ?? {};

  return (
    <section className="ideas-tab">
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}
      <div className="toolbar">
        <button
          type="button"
          className="secondary"
          data-testid="idea-archived-toggle"
          aria-pressed={showArchived}
          onClick={() => setShowArchived(!showArchived)}
        >
          {showArchived ? "Xem mục đang dùng" : "Xem mục đã lưu trữ"}
        </button>
        {!productArchived && !creating && (
          <button type="button" data-testid="idea-create-open" onClick={() => setCreating(true)}>
            Thêm ý tưởng
          </button>
        )}
      </div>

      {creating && (
        <form className="panel" noValidate onSubmit={submitCreate}>
          <h2>Ý tưởng mới</h2>
          <FormField id="idea-create-content" label="Nội dung" error={createFields.content}>
            {(control) => (
              <textarea
                {...control}
                rows={3}
                data-testid="idea-create-content"
                readOnly={create.isPending}
                value={draft.content}
                onChange={(event) => setDraft({ ...draft, content: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="idea-create-url" label="Link" error={createFields.url}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="idea-create-url"
                readOnly={create.isPending}
                value={draft.url}
                onChange={(event) => setDraft({ ...draft, url: event.target.value })}
              />
            )}
          </FormField>
          <div className="actions">
            {createFailure?.message && <p role="alert">{createFailure.message}</p>}
            <button type="submit" data-testid="idea-create-submit" disabled={create.isPending}>
              Thêm
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="idea-create-cancel"
              disabled={create.isPending}
              onClick={cancelCreate}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {ideas.isError && ideas.data !== undefined && (
        <LoadError message={messageOf(ideas.error)} onRetry={() => void ideas.refetch()} />
      )}
      {ideas.isPending ? (
        <p role="status">Đang tải ý tưởng…</p>
      ) : ideas.data === undefined ? (
        <LoadError message={messageOf(ideas.error)} onRetry={() => void ideas.refetch()} />
      ) : ideas.data.length === 0 ? (
        <p>{showArchived ? EMPTY_ARCHIVED : EMPTY_ACTIVE}</p>
      ) : (
        <ul className="item-list">
          {ideas.data.map((idea) => {
            const isArchived = idea.archived_at !== null;
            if (editingId === idea.id) {
              return (
                <li key={idea.id} className="item-row idea-row">
                  <form className="inline-form" noValidate onSubmit={(event) => submitEdit(event, idea)}>
                    <FormField id="idea-edit-content" label="Nội dung" error={editFields.content}>
                      {(control) => (
                        <textarea
                          {...control}
                          rows={3}
                          data-testid="idea-edit-content"
                          readOnly={save.isPending}
                          value={editDraft.content}
                          onChange={(event) => setEditDraft({ ...editDraft, content: event.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id="idea-edit-url" label="Link" error={editFields.url}>
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          data-testid="idea-edit-url"
                          readOnly={save.isPending}
                          value={editDraft.url}
                          onChange={(event) => setEditDraft({ ...editDraft, url: event.target.value })}
                        />
                      )}
                    </FormField>
                    <div className="actions">
                      {editFailure?.message && <p role="alert">{editFailure.message}</p>}
                      <button type="submit" data-testid="idea-edit-save" disabled={save.isPending}>
                        Lưu
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        data-testid="idea-edit-cancel"
                        disabled={save.isPending}
                        onClick={() => setEditingId(null)}
                      >
                        Hủy
                      </button>
                    </div>
                  </form>
                </li>
              );
            }
            return (
              <li key={idea.id} className="item-row idea-row">
                <div className="link-body">
                  <div className="link-title">
                    <span className="badge">{sourceText(idea.source)}</span>
                    {isArchived && <span className="badge">Đã lưu trữ</span>}
                  </div>
                  <p className="multiline">{idea.content}</p>
                  {idea.url && (
                    <a
                      href={idea.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="wrap"
                      data-testid="idea-row-url"
                    >
                      {idea.url}
                    </a>
                  )}
                </div>
                <div className="actions">
                  {!isArchived && (
                    <button
                      type="button"
                      data-testid="idea-row-write"
                      disabled={productArchived}
                      onClick={() => navigate(`/products/${id}/posts?idea=${idea.id}`)}
                    >
                      Viết bài
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    data-testid="idea-edit-open"
                    disabled={productArchived || isArchived}
                    onClick={() => openEdit(idea)}
                  >
                    Sửa
                  </button>
                  {isArchived ? (
                    <button
                      type="button"
                      data-testid="idea-row-restore"
                      disabled={productArchived || restore.isPending}
                      onClick={() => restore.mutate(idea.id)}
                    >
                      Khôi phục
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      data-testid="idea-row-archive"
                      disabled={productArchived || archive.isPending}
                      onClick={() => archive.mutate(idea.id)}
                    >
                      Lưu trữ
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {(archive.isError || restore.isError) && <p role="alert">{messageOf(archive.error ?? restore.error)}</p>}
    </section>
  );
}
