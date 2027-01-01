import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { productQuery } from "../pages/ProductPage";
import { FormField, focusFirstError, splitError } from "./FormField";
import { LoadError } from "./LoadError";

type LinkOut = components["schemas"]["LinkOut"];

const GOAL_ORDER = ["goal", "audience"];

interface Draft {
  goal: string;
  audience: string;
}

// The Fanpage tab of a product: linked pages with their goals, and a form to link another active page.
export function ProductFanpages() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const links = useQuery({
    queryKey: ["product", id, "fanpages"],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}/fanpages", { params: { path: { product_id: id } } })),
  });
  const active = useQuery({
    queryKey: ["fanpages", "active"],
    queryFn: () => unwrap(api.GET("/api/fanpages", { params: { query: { archived: false } } })),
  });

  const [pick, setPick] = useState<number | null>(null);
  const [addDraft, setAddDraft] = useState<Draft>({ goal: "", audience: "" });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>({ goal: "", audience: "" });
  const [removingId, setRemovingId] = useState<number | null>(null);
  const addSending = useRef(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["product", id, "fanpages"] });

  const addLink = useMutation({
    mutationFn: (fanpageId: number) =>
      unwrap(
        api.PUT("/api/products/{product_id}/fanpages/{fanpage_id}", {
          params: { path: { product_id: id, fanpage_id: fanpageId } },
          body: addDraft,
        }),
      ),
    onSuccess: () => {
      setAddDraft({ goal: "", audience: "" });
      void refresh();
    },
    onSettled: () => {
      addSending.current = false;
    },
    onError: (error) => focusFirstError("link-add", GOAL_ORDER, error),
  });

  const editLink = useMutation({
    mutationFn: (fanpageId: number) =>
      unwrap(
        api.PUT("/api/products/{product_id}/fanpages/{fanpage_id}", {
          params: { path: { product_id: id, fanpage_id: fanpageId } },
          body: editDraft,
        }),
      ),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
    },
    onError: (error) => focusFirstError("link-edit", GOAL_ORDER, error),
  });

  const removeLink = useMutation({
    mutationFn: (fanpageId: number) =>
      unwrap(
        api.DELETE("/api/products/{product_id}/fanpages/{fanpage_id}", {
          params: { path: { product_id: id, fanpage_id: fanpageId } },
        }),
      ),
    onSuccess: async () => {
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["fanpages"] })]);
      setRemovingId(null);
    },
  });

  if (product.isPending || links.isPending || active.isPending) {
    return <p role="status">Đang tải fanpage…</p>;
  }

  // A failed refetch keeps the lists on screen; only a load with no data yet replaces them.
  const retryAll = () => {
    void product.refetch();
    void links.refetch();
    void active.refetch();
  };
  const failed = product.isError || links.isError || active.isError;
  if (product.data === undefined || links.data === undefined || active.data === undefined) {
    const error = product.error ?? links.error ?? active.error;
    return <LoadError message={messageOf(error)} onRetry={retryAll} />;
  }

  const archived = product.data.archived_at !== null;
  const linkedIds = new Set(links.data.map((link) => link.fanpage.id));
  const available = active.data.filter((fanpage) => !linkedIds.has(fanpage.id));
  const chosen = available.find((fanpage) => fanpage.id === pick) ?? available[0];
  const addFailure = addLink.isError ? splitError(addLink.error) : null;
  const editFailure = editLink.isError ? splitError(editLink.error) : null;

  function openEdit(link: LinkOut) {
    editLink.reset();
    setEditDraft({ goal: link.goal, audience: link.audience ?? "" });
    setEditingId(link.fanpage.id);
  }

  function saveEdit(event: FormEvent, link: LinkOut) {
    event.preventDefault();
    if (editLink.isPending) return;
    if (editDraft.goal === link.goal && editDraft.audience === (link.audience ?? "")) {
      setEditingId(null);
      return;
    }
    editLink.mutate(link.fanpage.id);
  }

  function submitAdd(event: FormEvent) {
    event.preventDefault();
    if (chosen === undefined || addSending.current || links.isFetching) return;
    addSending.current = true;
    addLink.mutate(chosen.id);
  }

  return (
    <section className="fanpage-tab">
      {failed && (
        <LoadError message={messageOf(product.error ?? links.error ?? active.error)} onRetry={retryAll} />
      )}
      {removeLink.isError && <p role="alert">{messageOf(removeLink.error)}</p>}

      {links.data.length === 0 ? (
        <p>Sản phẩm này chưa gắn fanpage nào.</p>
      ) : (
        <ul className="item-list">
          {links.data.map((link) => {
            const fanpage = link.fanpage;
            const fanpageArchived = fanpage.archived_at !== null;
            const isEditing = editingId === fanpage.id;
            const isRemoving = removingId === fanpage.id;
            return (
              <li key={fanpage.id} className="item-row link-row">
                <div className="link-body">
                  <div className="link-title">
                    <strong>{fanpage.name}</strong>
                    {fanpageArchived && <span className="badge">Đã lưu trữ</span>}
                  </div>
                  <a href={fanpage.url} target="_blank" rel="noopener noreferrer" className="wrap" data-testid="link-fanpage-url">
                    {fanpage.url}
                  </a>

                  {isEditing ? (
                    <form className="inline-form" noValidate onSubmit={(event) => saveEdit(event, link)}>
                      <FormField id="link-edit-goal" label="Mục tiêu" error={editFailure?.fields.goal}>
                        {(control) => (
                          <textarea
                            {...control}
                            rows={2}
                            data-testid="link-edit-goal"
                            readOnly={editLink.isPending}
                            value={editDraft.goal}
                            onChange={(event) => setEditDraft({ ...editDraft, goal: event.target.value })}
                          />
                        )}
                      </FormField>
                      <FormField id="link-edit-audience" label="Đối tượng" error={editFailure?.fields.audience}>
                        {(control) => (
                          <textarea
                            {...control}
                            rows={2}
                            data-testid="link-edit-audience"
                            readOnly={editLink.isPending}
                            value={editDraft.audience}
                            onChange={(event) => setEditDraft({ ...editDraft, audience: event.target.value })}
                          />
                        )}
                      </FormField>
                      <div className="actions">
                        {editFailure?.message && <p role="alert">{editFailure.message}</p>}
                        <button type="submit" data-testid="link-edit-save" disabled={editLink.isPending}>
                          Lưu
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          data-testid="link-edit-cancel"
                          disabled={editLink.isPending}
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="multiline">
                        <span className="label">Mục tiêu:</span> {link.goal}
                      </p>
                      {link.audience && (
                        <p className="multiline">
                          <span className="label">Đối tượng:</span> {link.audience}
                        </p>
                      )}
                    </>
                  )}

                  {!isEditing &&
                    (isRemoving ? (
                      <div className="actions">
                        <span>Gỡ fanpage này khỏi sản phẩm? Mục tiêu đã ghi sẽ mất.</span>
                        <button
                          type="button"
                          data-testid="link-remove-confirm"
                          disabled={removeLink.isPending}
                          onClick={() => removeLink.mutate(fanpage.id)}
                        >
                          Gỡ
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          data-testid="link-remove-cancel"
                          disabled={removeLink.isPending}
                          onClick={() => setRemovingId(null)}
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <div className="actions">
                        <button
                          type="button"
                          className="secondary"
                          data-testid="link-edit-open"
                          disabled={archived || fanpageArchived}
                          onClick={() => openEdit(link)}
                        >
                          Sửa mục tiêu
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          data-testid="link-remove-open"
                          disabled={archived}
                          onClick={() => setRemovingId(fanpage.id)}
                        >
                          Gỡ
                        </button>
                      </div>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {archived ? (
        <p className="notice">Sản phẩm đã lưu trữ, khôi phục trước khi gắn hoặc gỡ fanpage.</p>
      ) : active.data.length === 0 ? (
        <p>
          Chưa có fanpage nào đang dùng. <Link to="/fanpages" data-testid="fanpage-tab-to-fanpages">Tạo fanpage</Link>
        </p>
      ) : available.length === 0 ? (
        <p>Tất cả fanpage đang dùng đã được gắn vào sản phẩm này.</p>
      ) : (
        <form className="panel" noValidate onSubmit={submitAdd}>
          <h2>Gắn fanpage</h2>
          <FormField id="link-add-fanpage" label="Fanpage">
            {(control) => (
              <select
                {...control}
                data-testid="link-add-fanpage"
                disabled={addLink.isPending}
                value={chosen?.id}
                onChange={(event) => setPick(Number(event.target.value))}
              >
                {available.map((fanpage) => (
                  <option key={fanpage.id} value={fanpage.id}>
                    {fanpage.name}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <FormField id="link-add-goal" label="Mục tiêu" error={addFailure?.fields.goal}>
            {(control) => (
              <textarea
                {...control}
                rows={2}
                data-testid="link-add-goal"
                readOnly={addLink.isPending}
                value={addDraft.goal}
                onChange={(event) => setAddDraft({ ...addDraft, goal: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="link-add-audience" label="Đối tượng" error={addFailure?.fields.audience}>
            {(control) => (
              <textarea
                {...control}
                rows={2}
                data-testid="link-add-audience"
                readOnly={addLink.isPending}
                value={addDraft.audience}
                onChange={(event) => setAddDraft({ ...addDraft, audience: event.target.value })}
              />
            )}
          </FormField>
          <div className="actions">
            {addFailure?.message && <p role="alert">{addFailure.message}</p>}
            <button type="submit" data-testid="link-add-submit" disabled={addLink.isPending || links.isFetching}>
              Gắn fanpage
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
