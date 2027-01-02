import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import { sourceText } from "../lib/source";
import { productQuery } from "./ProductPage";

type SeriesOut = components["schemas"]["SeriesOut"];
type SeriesUpdate = components["schemas"]["SeriesUpdate"];
type PostSummary = components["schemas"]["PostSummary"];

const FIELD_ORDER = ["title", "event", "audience", "storyline"];
const EMPTY_ACTIVE = "Chưa có chuỗi bài nào. Bấm Tạo chuỗi bài để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có chuỗi bài nào được lưu trữ.";
const ARCHIVED_PRODUCT = "Sản phẩm đã lưu trữ, khôi phục trước khi thêm hoặc sửa chuỗi bài.";
const ARCHIVED_SERIES = "Chuỗi bài đã lưu trữ, khôi phục trước khi sắp xếp lại bài.";
const MISSING = "Không tìm thấy chuỗi bài này.";
const NO_POSTS = "Chuỗi này chưa có bài nào.";
const STATUS_TEXT: Record<"draft" | "approved", string> = { draft: "Nháp", approved: "Đã duyệt" };

interface Draft {
  title: string;
  event: string;
  audience: string;
  storyline: string;
}

const BLANK: Draft = { title: "", event: "", audience: "", storyline: "" };

export function seriesQuery(productId: number, archived: boolean) {
  return {
    queryKey: ["product", productId, "series", archived ? "archived" : "active"],
    queryFn: () =>
      unwrap(
        api.GET("/api/products/{product_id}/series", {
          params: { path: { product_id: productId }, query: { archived } },
        }),
      ),
  };
}

function Missing({ id }: { id: number }) {
  return (
    <section>
      <h1>Chuỗi bài</h1>
      <p>{MISSING}</p>
      <Link to={`/products/${id}/series`} data-testid="series-back">
        Về danh sách chuỗi bài
      </Link>
    </section>
  );
}

// One list of series, active or archived, with a form to add or edit them.
export function SeriesPage() {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(BLANK);
  const series = useQuery(seriesQuery(id, showArchived));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["product", id, "series"] });

  // A ref, not isPending: the state lags one render, so a double click would send two requests.
  const sending = useRef(false);
  const create = useMutation({
    mutationFn: () =>
      unwrap(api.POST("/api/products/{product_id}/series", { params: { path: { product_id: id } }, body: draft })),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: () => {
      setDraft(BLANK);
      setCreating(false);
      void refresh();
    },
    onError: (error) => focusFirstError("series-create", FIELD_ORDER, error),
  });

  const save = useMutation({
    mutationFn: ({ seriesId, body }: { seriesId: number; body: SeriesUpdate }) =>
      unwrap(api.PATCH("/api/series/{series_id}", { params: { path: { series_id: seriesId } }, body })),
    onSuccess: async () => {
      await refresh();
      setEditingId(null);
    },
    onError: (error) => focusFirstError("series-edit", FIELD_ORDER, error),
  });

  const archive = useMutation({
    mutationFn: (seriesId: number) =>
      unwrap(api.POST("/api/series/{series_id}/archive", { params: { path: { series_id: seriesId } } })),
    onSuccess: refresh,
  });

  const restore = useMutation({
    mutationFn: (seriesId: number) =>
      unwrap(api.POST("/api/series/{series_id}/restore", { params: { path: { series_id: seriesId } } })),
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

  function openEdit(item: SeriesOut) {
    save.reset();
    setEditDraft({
      title: item.title,
      event: item.event ?? "",
      audience: item.audience ?? "",
      storyline: item.storyline ?? "",
    });
    setEditingId(item.id);
  }

  function submitEdit(event: FormEvent, item: SeriesOut) {
    event.preventDefault();
    if (save.isPending) return;
    const body: SeriesUpdate = {};
    if (editDraft.title !== item.title) body.title = editDraft.title;
    if (editDraft.event !== (item.event ?? "")) body.event = editDraft.event;
    if (editDraft.audience !== (item.audience ?? "")) body.audience = editDraft.audience;
    if (editDraft.storyline !== (item.storyline ?? "")) body.storyline = editDraft.storyline;
    if (Object.keys(body).length === 0) {
      setEditingId(null);
      return;
    }
    save.mutate({ seriesId: item.id, body });
  }

  const createFailure = create.isError ? splitError(create.error) : null;
  const createFields: FieldErrors = createFailure?.fields ?? {};
  const editFailure = save.isError ? splitError(save.error) : null;
  const editFields: FieldErrors = editFailure?.fields ?? {};

  return (
    <section className="series-tab">
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}
      <div className="toolbar">
        <button
          type="button"
          className="secondary"
          data-testid="series-archived-toggle"
          aria-pressed={showArchived}
          onClick={() => setShowArchived(!showArchived)}
        >
          {showArchived ? "Xem mục đang dùng" : "Xem mục đã lưu trữ"}
        </button>
        {!productArchived && !creating && (
          <button type="button" data-testid="series-create-open" onClick={() => setCreating(true)}>
            Tạo chuỗi bài
          </button>
        )}
      </div>

      {creating && (
        <form className="panel" noValidate onSubmit={submitCreate}>
          <h2>Chuỗi bài mới</h2>
          <FormSeriesFields
            prefix="series-create"
            values={draft}
            errors={createFields}
            readOnly={create.isPending}
            onChange={setDraft}
            mode="create"
          />
          <div className="actions">
            {createFailure?.message && <p role="alert">{createFailure.message}</p>}
            <button type="submit" data-testid="series-create-submit" disabled={create.isPending}>
              Tạo
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="series-create-cancel"
              disabled={create.isPending}
              onClick={cancelCreate}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {series.isError && series.data !== undefined && (
        <LoadError message={messageOf(series.error)} onRetry={() => void series.refetch()} />
      )}
      {series.isPending ? (
        <p role="status">Đang tải chuỗi bài…</p>
      ) : series.data === undefined ? (
        <LoadError message={messageOf(series.error)} onRetry={() => void series.refetch()} />
      ) : series.data.length === 0 ? (
        <p>{showArchived ? EMPTY_ARCHIVED : EMPTY_ACTIVE}</p>
      ) : (
        <ul className="item-list">
          {series.data.map((item) => {
            const isArchived = item.archived_at !== null;
            if (editingId === item.id) {
              return (
                <li key={item.id} className="item-row series-row">
                  <form className="inline-form" noValidate onSubmit={(event) => submitEdit(event, item)}>
                    <FormSeriesFields
                      prefix="series-edit"
                      values={editDraft}
                      errors={editFields}
                      readOnly={save.isPending}
                      onChange={setEditDraft}
                      mode="edit"
                    />
                    <div className="actions">
                      {editFailure?.message && <p role="alert">{editFailure.message}</p>}
                      <button type="submit" data-testid="series-edit-save" disabled={save.isPending}>
                        Lưu
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        data-testid="series-edit-cancel"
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
              <li key={item.id} className="item-row series-row">
                <div className="link-body">
                  <div className="link-title">
                    <span className="badge">{sourceText(item.source)}</span>
                    {isArchived && <span className="badge">Đã lưu trữ</span>}
                  </div>
                  <strong className="wrap">{item.title}</strong>
                  <p className="multiline">
                    <span className="label">{item.post_count} bài</span>
                  </p>
                  {item.event && (
                    <p className="multiline">
                      <span className="label">Sự kiện:</span> {item.event}
                    </p>
                  )}
                  {item.audience && (
                    <p className="multiline">
                      <span className="label">Đối tượng:</span> {item.audience}
                    </p>
                  )}
                  {item.storyline && (
                    <p className="multiline">
                      <span className="label">Cốt truyện:</span> {item.storyline}
                    </p>
                  )}
                </div>
                <div className="actions">
                  <Link to={`/products/${id}/series/${item.id}`} data-testid="series-row-open">
                    Mở chuỗi
                  </Link>
                  <button
                    type="button"
                    className="secondary"
                    data-testid="series-edit-open"
                    disabled={productArchived || isArchived}
                    onClick={() => openEdit(item)}
                  >
                    Sửa
                  </button>
                  {isArchived ? (
                    <button
                      type="button"
                      data-testid="series-row-restore"
                      disabled={productArchived || restore.isPending}
                      onClick={() => restore.mutate(item.id)}
                    >
                      Khôi phục
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="secondary"
                      data-testid="series-row-archive"
                      disabled={productArchived || archive.isPending}
                      onClick={() => archive.mutate(item.id)}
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

interface SeriesFieldsProps {
  prefix: string;
  values: Draft;
  errors: FieldErrors;
  readOnly: boolean;
  onChange: (next: Draft) => void;
  mode: "create" | "edit";
}

// The four text fields of a series, shared by the create and edit forms.
function FormSeriesFields({ prefix, values, errors, readOnly, onChange, mode }: SeriesFieldsProps) {
  // Each input carries its own literal testid, because the create and edit forms can be open together.
  const create = mode === "create";
  return (
    <>
      <FormField id={`${prefix}-title`} label="Tên chuỗi" error={errors.title}>
        {(control) =>
          create ? (
            <input
              {...control}
              type="text"
              data-testid="series-create-title"
              readOnly={readOnly}
              value={values.title}
              onChange={(event) => onChange({ ...values, title: event.target.value })}
            />
          ) : (
            <input
              {...control}
              type="text"
              data-testid="series-edit-title"
              readOnly={readOnly}
              value={values.title}
              onChange={(event) => onChange({ ...values, title: event.target.value })}
            />
          )
        }
      </FormField>
      <FormField id={`${prefix}-event`} label="Sự kiện" error={errors.event}>
        {(control) =>
          create ? (
            <input
              {...control}
              type="text"
              data-testid="series-create-event"
              readOnly={readOnly}
              value={values.event}
              onChange={(event) => onChange({ ...values, event: event.target.value })}
            />
          ) : (
            <input
              {...control}
              type="text"
              data-testid="series-edit-event"
              readOnly={readOnly}
              value={values.event}
              onChange={(event) => onChange({ ...values, event: event.target.value })}
            />
          )
        }
      </FormField>
      <FormField id={`${prefix}-audience`} label="Đối tượng" error={errors.audience}>
        {(control) =>
          create ? (
            <textarea
              {...control}
              rows={2}
              data-testid="series-create-audience"
              readOnly={readOnly}
              value={values.audience}
              onChange={(event) => onChange({ ...values, audience: event.target.value })}
            />
          ) : (
            <textarea
              {...control}
              rows={2}
              data-testid="series-edit-audience"
              readOnly={readOnly}
              value={values.audience}
              onChange={(event) => onChange({ ...values, audience: event.target.value })}
            />
          )
        }
      </FormField>
      <FormField id={`${prefix}-storyline`} label="Cốt truyện" error={errors.storyline}>
        {(control) =>
          create ? (
            <textarea
              {...control}
              rows={3}
              data-testid="series-create-storyline"
              readOnly={readOnly}
              value={values.storyline}
              onChange={(event) => onChange({ ...values, storyline: event.target.value })}
            />
          ) : (
            <textarea
              {...control}
              rows={3}
              data-testid="series-edit-storyline"
              readOnly={readOnly}
              value={values.storyline}
              onChange={(event) => onChange({ ...values, storyline: event.target.value })}
            />
          )
        }
      </FormField>
    </>
  );
}

// One series with its posts in order. Claude's and the person's posts are reordered here with Lên and Xuống.
export function SeriesDetailPage() {
  const { id: productParam = "", seriesId = "" } = useParams();
  const id = Number(productParam);
  const sid = Number(seriesId);
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const active = useQuery(seriesQuery(id, false));
  const archived = useQuery(seriesQuery(id, true));
  const postsKey = ["product", id, "series", sid, "posts"];
  const posts = useQuery({
    queryKey: postsKey,
    enabled: /^\d+$/.test(seriesId),
    queryFn: () =>
      unwrap(api.GET("/api/products/{product_id}/posts", { params: { path: { product_id: id }, query: { series_id: sid } } })),
  });

  const sending = useRef(false);
  const reorder = useMutation({
    mutationFn: (postIds: number[]) =>
      unwrap(api.PUT("/api/series/{series_id}/order", { params: { path: { series_id: sid } }, body: { post_ids: postIds } })),
    onSettled: () => {
      sending.current = false;
    },
    // Either way the list reloads: after order_changed it is stale, and after success it shows the new order.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: postsKey }),
    onError: () => queryClient.invalidateQueries({ queryKey: postsKey }),
  });

  if (!/^\d+$/.test(seriesId)) return <Missing id={id} />;
  const found = active.data?.find((item) => item.id === sid) ?? archived.data?.find((item) => item.id === sid);
  if (found === undefined) {
    if (active.data !== undefined && archived.data !== undefined) return <Missing id={id} />;
    const failed = [active, archived].find((query) => query.isError && query.data === undefined);
    if (failed !== undefined) {
      return (
        <section>
          <LoadError message={messageOf(failed.error)} onRetry={() => void failed.refetch()} />
        </section>
      );
    }
    return (
      <section>
        <p role="status">Đang tải chuỗi bài…</p>
      </section>
    );
  }

  const productArchived = product.data?.archived_at != null;
  const seriesArchived = found.archived_at !== null;
  const locked = productArchived || seriesArchived;

  function move(index: number, delta: number, list: PostSummary[]) {
    if (sending.current) return;
    const ids = list.map((post) => post.id);
    const target = index + delta;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    sending.current = true;
    reorder.mutate(ids);
  }

  const list = posts.data ?? [];
  const reorderFailure = reorder.isError ? messageOf(reorder.error) : null;

  return (
    <section className="series-detail">
      <p>
        <Link to={`/products/${id}/series`} data-testid="series-back">
          Về danh sách chuỗi bài
        </Link>
      </p>
      <h1>{found.title}</h1>
      <p>
        <span className="badge">{sourceText(found.source)}</span>
        {seriesArchived && <span className="badge">Đã lưu trữ</span>}
      </p>
      <dl className="series-facts">
        <dt>Sự kiện</dt>
        <dd>{found.event ?? "Chưa ghi"}</dd>
        <dt>Đối tượng</dt>
        <dd className="multiline">{found.audience ?? "Chưa ghi"}</dd>
        <dt>Cốt truyện</dt>
        <dd className="multiline">{found.storyline ?? "Chưa ghi"}</dd>
      </dl>

      <h2>Các bài theo thứ tự</h2>
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}
      {seriesArchived && !productArchived && <p className="notice">{ARCHIVED_SERIES}</p>}
      {posts.isError && posts.data !== undefined && (
        <LoadError message={messageOf(posts.error)} onRetry={() => void posts.refetch()} />
      )}
      {reorderFailure && <p role="alert">{reorderFailure}</p>}
      {posts.isPending ? (
        <p role="status">Đang tải bài…</p>
      ) : posts.data === undefined ? (
        <LoadError message={messageOf(posts.error)} onRetry={() => void posts.refetch()} />
      ) : list.length === 0 ? (
        <p>{NO_POSTS}</p>
      ) : (
        <ol className="series-posts">
          {list.map((post, index) => (
            <li key={post.id} className="item-row series-post">
              <span className="post-position" aria-label={`Vị trí ${post.position}`}>
                {post.position}
              </span>
              <div className="link-body">
                <strong className="wrap">{post.title}</strong>
                {post.variants.length === 0 ? (
                  <p className="label">Chưa có bản nào.</p>
                ) : (
                  <ul className="variant-status">
                    {post.variants.map((variant) => (
                      <li key={variant.id}>
                        {variant.fanpage_name}: {STATUS_TEXT[variant.status]}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="actions">
                <Link to={`/products/${id}/posts/${post.id}`} data-testid="series-post-open">
                  Mở bài
                </Link>
                <button
                  type="button"
                  className="secondary"
                  data-testid="series-post-up"
                  disabled={locked || index === 0 || reorder.isPending}
                  onClick={() => move(index, -1, list)}
                >
                  Lên
                </button>
                <button
                  type="button"
                  className="secondary"
                  data-testid="series-post-down"
                  disabled={locked || index === list.length - 1 || reorder.isPending}
                  onClick={() => move(index, 1, list)}
                >
                  Xuống
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
