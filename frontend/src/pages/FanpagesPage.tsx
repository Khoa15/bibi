import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";

type FanpageOut = components["schemas"]["FanpageOut"];
type FanpageUpdate = components["schemas"]["FanpageUpdate"];

const FIELD_ORDER = ["name", "url", "notes"];
const EMPTY_ACTIVE = "Chưa có fanpage nào. Bấm Tạo fanpage để bắt đầu.";

interface Draft {
  name: string;
  url: string;
  notes: string;
}

const BLANK: Draft = { name: "", url: "", notes: "" };

export function FanpagesPage() {
  const queryClient = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(BLANK);

  const fanpages = useQuery({
    queryKey: ["fanpages", archived ? "archived" : "active"],
    queryFn: () => unwrap(api.GET("/api/fanpages", { params: { query: { archived } } })),
  });

  // Fanpage changes also show on product pages, so those are refreshed too.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["fanpages"] }),
      queryClient.invalidateQueries({ queryKey: ["product"] }),
    ]);

  // A ref, not isPending: the state lags one render, so a double click would send two requests.
  const sending = useRef(false);
  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/fanpages", {
          body: { name: draft.name, url: draft.url, notes: draft.notes },
        }),
      ),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      setDraft(BLANK);
      setCreating(false);
      refresh();
    },
    onError: (error) => focusFirstError("fanpage-create", FIELD_ORDER, error),
  });

  const save = useMutation({
    mutationFn: ({ id, body }: { id: number; body: FanpageUpdate }) =>
      unwrap(api.PATCH("/api/fanpages/{fanpage_id}", { params: { path: { fanpage_id: id } }, body })),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
    },
    onError: (error) => focusFirstError("fanpage-edit", FIELD_ORDER, error),
  });

  const archive = useMutation({
    mutationFn: (id: number) => unwrap(api.POST("/api/fanpages/{fanpage_id}/archive", { params: { path: { fanpage_id: id } } })),
    onSuccess: refresh,
  });

  const restore = useMutation({
    mutationFn: (id: number) => unwrap(api.POST("/api/fanpages/{fanpage_id}/restore", { params: { path: { fanpage_id: id } } })),
    onSuccess: refresh,
  });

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

  function openEdit(fanpage: FanpageOut) {
    save.reset();
    setEditDraft({ name: fanpage.name, url: fanpage.url, notes: fanpage.notes ?? "" });
    setEditingId(fanpage.id);
  }

  function submitEdit(event: FormEvent, fanpage: FanpageOut) {
    event.preventDefault();
    if (save.isPending) return;
    const body: FanpageUpdate = {};
    if (editDraft.name !== fanpage.name) body.name = editDraft.name;
    if (editDraft.url !== fanpage.url) body.url = editDraft.url;
    if (editDraft.notes !== (fanpage.notes ?? "")) body.notes = editDraft.notes;
    if (Object.keys(body).length === 0) {
      setEditingId(null);
      return;
    }
    save.mutate({ id: fanpage.id, body });
  }

  const createFields: FieldErrors = create.isError ? splitError(create.error).fields : {};
  const createMessage = create.isError ? splitError(create.error).message : null;
  const editFields: FieldErrors = save.isError ? splitError(save.error).fields : {};
  const editMessage = save.isError ? splitError(save.error).message : null;

  return (
    <section>
      <h1>Fanpage</h1>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Lọc fanpage">
          <button
            type="button"
            aria-pressed={!archived}
            data-testid="fanpages-filter-active"
            onClick={() => setArchived(false)}
          >
            Đang dùng
          </button>
          <button
            type="button"
            aria-pressed={archived}
            data-testid="fanpages-filter-archived"
            onClick={() => setArchived(true)}
          >
            Đã lưu trữ
          </button>
        </div>
        {!creating && (
          <button type="button" data-testid="fanpage-create-open" onClick={() => setCreating(true)}>
            Tạo fanpage
          </button>
        )}
      </div>

      {creating && (
        <form className="panel" noValidate onSubmit={submitCreate}>
          <h2>Fanpage mới</h2>
          <FormField id="fanpage-create-name" label="Tên fanpage" error={createFields.name}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="fanpage-create-name"
                readOnly={create.isPending}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="fanpage-create-url" label="Địa chỉ" error={createFields.url}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="fanpage-create-url"
                readOnly={create.isPending}
                value={draft.url}
                onChange={(event) => setDraft({ ...draft, url: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="fanpage-create-notes" label="Ghi chú" error={createFields.notes}>
            {(control) => (
              <textarea
                {...control}
                rows={2}
                data-testid="fanpage-create-notes"
                readOnly={create.isPending}
                value={draft.notes}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              />
            )}
          </FormField>
          <div className="actions">
            {createMessage && <p role="alert">{createMessage}</p>}
            <button type="submit" data-testid="fanpage-create-submit" disabled={create.isPending}>
              Tạo
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="fanpage-create-cancel"
              disabled={create.isPending}
              onClick={cancelCreate}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {fanpages.isError && fanpages.data !== undefined && (
        <LoadError message={messageOf(fanpages.error)} onRetry={() => void fanpages.refetch()} />
      )}
      {fanpages.isPending ? (
        <p role="status">Đang tải fanpage…</p>
      ) : fanpages.data === undefined ? (
        <LoadError message={messageOf(fanpages.error)} onRetry={() => void fanpages.refetch()} />
      ) : fanpages.data.length === 0 ? (
        <p>{archived ? "Chưa có fanpage nào được lưu trữ." : EMPTY_ACTIVE}</p>
      ) : (
        <ul className="item-list">
          {fanpages.data.map((fanpage) => {
            const isArchived = fanpage.archived_at !== null;
            if (editingId === fanpage.id) {
              return (
                <li key={fanpage.id} className="item-row fanpage-row">
                  <strong>{fanpage.name}</strong>
                  <form className="inline-form" noValidate onSubmit={(event) => submitEdit(event, fanpage)}>
                    <FormField id="fanpage-edit-name" label="Tên fanpage" error={editFields.name}>
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          data-testid="fanpage-edit-name"
                          readOnly={save.isPending}
                          value={editDraft.name}
                          onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id="fanpage-edit-url" label="Địa chỉ" error={editFields.url}>
                      {(control) => (
                        <input
                          {...control}
                          type="text"
                          data-testid="fanpage-edit-url"
                          readOnly={save.isPending}
                          value={editDraft.url}
                          onChange={(event) => setEditDraft({ ...editDraft, url: event.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id="fanpage-edit-notes" label="Ghi chú" error={editFields.notes}>
                      {(control) => (
                        <textarea
                          {...control}
                          rows={2}
                          data-testid="fanpage-edit-notes"
                          readOnly={save.isPending}
                          value={editDraft.notes}
                          onChange={(event) => setEditDraft({ ...editDraft, notes: event.target.value })}
                        />
                      )}
                    </FormField>
                    <div className="actions">
                      {editMessage && <p role="alert">{editMessage}</p>}
                      <button type="submit" data-testid="fanpage-edit-save" disabled={save.isPending}>
                        Lưu
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        data-testid="fanpage-edit-cancel"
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
              <li key={fanpage.id} className="item-row fanpage-row">
                <div className="link-body">
                  <div className="link-title">
                    <strong>{fanpage.name}</strong>
                    {isArchived && <span className="badge">Đã lưu trữ</span>}
                  </div>
                  <a
                    href={fanpage.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wrap"
                    data-testid="fanpage-row-url"
                  >
                    {fanpage.url}
                  </a>
                  {fanpage.notes && <p className="multiline">{fanpage.notes}</p>}
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    data-testid="fanpage-edit-open"
                    disabled={isArchived}
                    onClick={() => openEdit(fanpage)}
                  >
                    Sửa
                  </button>
                  {isArchived ? (
                    <button
                      type="button"
                      data-testid="fanpage-row-restore"
                      disabled={restore.isPending}
                      onClick={() => restore.mutate(fanpage.id)}
                    >
                      Khôi phục
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      data-testid="fanpage-row-archive"
                      disabled={archive.isPending}
                      onClick={() => archive.mutate(fanpage.id)}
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
