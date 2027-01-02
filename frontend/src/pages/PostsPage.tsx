import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import { productQuery } from "./ProductPage";

type PostSummary = components["schemas"]["PostSummary"];
type LinkOut = components["schemas"]["LinkOut"];

const FIELD_ORDER = ["title"];
const EMPTY_ACTIVE = "Chưa có bài viết nào. Bấm Viết bài để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có bài viết nào được lưu trữ.";
const EMPTY_SERIES = "Chuỗi này chưa có bài viết nào.";
const NO_PAGES = "Sản phẩm chưa gắn fanpage nào. Hãy gắn fanpage ở tab Fanpage, bài vẫn tạo được.";
const ARCHIVED_PRODUCT = "Sản phẩm đã lưu trữ, khôi phục trước khi thêm hoặc sửa bài.";
const UNKNOWN_IDEA = "Ý tưởng này không còn dùng được (đã lưu trữ hoặc không tồn tại), bài sẽ không gắn với ý tưởng.";
export const STATUS_TEXT = { draft: "Nháp", approved: "Đã duyệt" } as const;

// Lists posts of one product, optionally of one series or archived ones.
export function postsQuery(id: number, archived: boolean, seriesId: number | null) {
  return {
    queryKey: ["product", id, "posts", "list", archived ? "archived" : "active", seriesId],
    queryFn: () =>
      unwrap(
        api.GET("/api/products/{product_id}/posts", {
          params: { path: { product_id: id }, query: { archived, series_id: seriesId } },
        }),
      ),
  };
}

export function seriesListQuery(id: number) {
  return {
    queryKey: ["product", id, "series", "active"],
    queryFn: () =>
      unwrap(api.GET("/api/products/{product_id}/series", { params: { path: { product_id: id }, query: { archived: false } } })),
  };
}

export function linksQuery(id: number) {
  return {
    queryKey: ["product", id, "links"],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}/fanpages", { params: { path: { product_id: id } } })),
  };
}

export function ideasQuery(id: number) {
  return {
    queryKey: ["product", id, "ideas", "active"],
    queryFn: () =>
      unwrap(api.GET("/api/products/{product_id}/ideas", { params: { path: { product_id: id }, query: { archived: false } } })),
  };
}

interface Draft {
  title: string;
  seriesId: string;
  fanpageIds: number[];
}

const BLANK: Draft = { title: "", seriesId: "", fanpageIds: [] };

export function PostsPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const [showArchived, setShowArchived] = useState(false);
  const [filterSeries, setFilterSeries] = useState("");
  const ideaParam = params.get("idea");
  const [creating, setCreating] = useState(ideaParam !== null);
  const [draft, setDraft] = useState<Draft>(BLANK);

  const posts = useQuery(postsQuery(id, showArchived, filterSeries === "" ? null : Number(filterSeries)));
  const series = useQuery(seriesListQuery(id));
  const links = useQuery(linksQuery(id));
  const ideas = useQuery(ideasQuery(id));
  const idea = ideaParam === null ? null : (ideas.data?.find((item) => String(item.id) === ideaParam) ?? null);
  const unknownIdea = ideaParam !== null && ideas.data !== undefined && idea === null;
  // The form waits for the ideas and the fanpages: a post sent before they arrive would silently lose them.
  const ideaWaiting = ideaParam !== null && ideas.data === undefined;
  const createWaiting = ideaWaiting || links.data === undefined;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["product", id, "posts"] });
  const refreshSeries = () => queryClient.invalidateQueries({ queryKey: ["product", id, "series"] });

  // A ref, not isPending: the state lags one render, so a double click would send two requests.
  const sending = useRef(false);
  const create = useMutation({
    mutationFn: () => {
      const seriesId = draft.seriesId === "" ? null : Number(draft.seriesId);
      return unwrap(
        api.POST("/api/products/{product_id}/posts", {
          params: { path: { product_id: id } },
          body: {
            title: draft.title,
            series_id: seriesId,
            idea_id: idea?.id ?? null,
            variants: draft.fanpageIds.map((fanpage_id) => ({ fanpage_id, type: "text" as const, body: "", hooks: [], asset_ids: [] })),
          },
        }),
      );
    },
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: async (post) => {
      await refresh();
      await refreshSeries();
      navigate(`/products/${id}/posts/${post.id}`);
    },
    onError: (error) => focusFirstError("post-create", FIELD_ORDER, error),
  });

  const archive = useMutation({
    mutationFn: (postId: number) =>
      unwrap(api.POST("/api/posts/{post_id}/archive", { params: { path: { post_id: postId } } })),
    onSuccess: async () => {
      await refresh();
      await refreshSeries();
    },
  });

  const restore = useMutation({
    mutationFn: (postId: number) =>
      unwrap(api.POST("/api/posts/{post_id}/restore", { params: { path: { post_id: postId } } })),
    onSuccess: async () => {
      await refresh();
      await refreshSeries();
    },
  });

  if (product.data === undefined) return null;
  const productArchived = product.data.archived_at !== null;
  const pages: LinkOut[] = (links.data ?? []).filter((link) => link.fanpage.archived_at === null);

  function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (sending.current || createWaiting) return;
    sending.current = true;
    create.mutate();
  }

  function cancelCreate() {
    create.reset();
    setDraft(BLANK);
    setCreating(false);
    if (ideaParam !== null) setParams({}, { replace: true });
  }

  function togglePage(fanpageId: number) {
    setDraft((prev) => ({
      ...prev,
      fanpageIds: prev.fanpageIds.includes(fanpageId)
        ? prev.fanpageIds.filter((item) => item !== fanpageId)
        : [...prev.fanpageIds, fanpageId],
    }));
  }

  const createFailure = create.isError ? splitError(create.error) : null;
  const createFields: FieldErrors = createFailure?.fields ?? {};
  const list = posts.data ?? [];

  return (
    <section className="posts-tab">
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}
      <div className="toolbar">
        <div className="field">
          <label htmlFor="post-filter-series">Chuỗi</label>
          <select
            id="post-filter-series"
            data-testid="post-filter-series"
            value={filterSeries}
            onChange={(event) => setFilterSeries(event.target.value)}
          >
            <option value="">Tất cả bài</option>
            {(series.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="secondary"
          data-testid="post-archived-toggle"
          aria-pressed={showArchived}
          onClick={() => setShowArchived(!showArchived)}
        >
          {showArchived ? "Xem bài đang dùng" : "Xem bài đã lưu trữ"}
        </button>
        {!productArchived && !creating && (
          <button
            type="button"
            data-testid="post-create-open"
            onClick={() => setCreating(true)}
          >
            Viết bài
          </button>
        )}
      </div>

      {creating && (
        <form className="panel" noValidate onSubmit={submitCreate}>
          <h2>Bài mới</h2>
          {idea && (
            <div className="notice">
              <p className="label">Từ ý tưởng</p>
              <p className="multiline">{idea.content}</p>
            </div>
          )}
          {ideaWaiting && ideas.isError && (
            <LoadError message={messageOf(ideas.error)} onRetry={() => void ideas.refetch()} />
          )}
          {ideaWaiting && !ideas.isError && <p role="status">Đang tải ý tưởng…</p>}
          {unknownIdea && <p className="notice" role="status">{UNKNOWN_IDEA}</p>}
          <FormField id="post-create-title" label="Tiêu đề" error={createFields.title}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="post-create-title"
                readOnly={create.isPending}
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="post-create-series" label="Chuỗi">
            {(control) => (
              <select
                {...control}
                data-testid="post-create-series"
                disabled={create.isPending}
                value={draft.seriesId}
                onChange={(event) => setDraft({ ...draft, seriesId: event.target.value })}
              >
                <option value="">Không thuộc chuỗi nào</option>
                {(series.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <fieldset className="checks">
            <legend>Fanpage</legend>
            {links.data === undefined ? (
              links.isError ? (
                <LoadError message={messageOf(links.error)} onRetry={() => void links.refetch()} />
              ) : (
                <p role="status">Đang tải fanpage…</p>
              )
            ) : pages.length === 0 ? (
              <p>
                {NO_PAGES} <Link to={`/products/${id}/fanpages`} data-testid="post-fanpage-link">
                  Mở tab Fanpage
                </Link>
              </p>
            ) : (
              pages.map((link) => (
                <label key={link.fanpage.id}>
                  <input
                    type="checkbox"
                    data-testid="post-create-fanpage"
                    disabled={create.isPending}
                    checked={draft.fanpageIds.includes(link.fanpage.id)}
                    onChange={() => togglePage(link.fanpage.id)}
                  />
                  {link.fanpage.name}
                </label>
              ))
            )}
          </fieldset>
          <div className="actions">
            {createFailure?.message && <p role="alert">{createFailure.message}</p>}
            <button type="submit" data-testid="post-create-submit" disabled={create.isPending || createWaiting}>
              Tạo bài
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="post-create-cancel"
              disabled={create.isPending}
              onClick={cancelCreate}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {posts.isError && posts.data !== undefined && (
        <LoadError message={messageOf(posts.error)} onRetry={() => void posts.refetch()} />
      )}
      {posts.isPending ? (
        <p role="status">Đang tải bài…</p>
      ) : posts.data === undefined ? (
        <LoadError message={messageOf(posts.error)} onRetry={() => void posts.refetch()} />
      ) : list.length === 0 ? (
        <p>{filterSeries !== "" ? EMPTY_SERIES : showArchived ? EMPTY_ARCHIVED : EMPTY_ACTIVE}</p>
      ) : (
        <ul className="item-list">
          {list.map((post) => (
            <PostRow
              key={post.id}
              post={post}
              productId={id}
              productArchived={productArchived}
              archived={showArchived}
              busy={archive.isPending || restore.isPending}
              onArchive={() => archive.mutate(post.id)}
              onRestore={() => restore.mutate(post.id)}
            />
          ))}
        </ul>
      )}
      {(archive.isError || restore.isError) && <p role="alert">{messageOf(archive.error ?? restore.error)}</p>}
    </section>
  );
}

function PostRow({
  post,
  productId,
  productArchived,
  archived,
  busy,
  onArchive,
  onRestore,
}: {
  post: PostSummary;
  productId: number;
  productArchived: boolean;
  archived: boolean;
  busy: boolean;
  onArchive: () => void;
  onRestore: () => void;
}) {
  return (
    <li className="item-row post-row">
      <div className="link-body">
        <div className="link-title">
          <Link to={`/products/${productId}/posts/${post.id}`} className="wrap" data-testid="post-row-title">
            {post.title}
          </Link>
          {post.series_title && <span className="badge">{post.series_title}</span>}
          {archived && <span className="badge">Đã lưu trữ</span>}
        </div>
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
        {archived ? (
          <button
            type="button"
            data-testid="post-row-restore"
            disabled={productArchived || busy}
            onClick={onRestore}
          >
            Khôi phục
          </button>
        ) : (
          <button
            type="button"
            className="secondary"
            data-testid="post-row-archive"
            disabled={productArchived || busy}
            onClick={onArchive}
          >
            Lưu trữ
          </button>
        )}
      </div>
    </li>
  );
}
