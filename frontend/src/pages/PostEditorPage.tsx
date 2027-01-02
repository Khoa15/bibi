import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { FormField, focusFirstError, splitError } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import { VariantEditor } from "../components/VariantEditor";
import { productQuery } from "./ProductPage";
import { STATUS_TEXT, linksQuery, seriesListQuery } from "./PostsPage";

type PostDetail = components["schemas"]["PostDetail"];
type VariantOut = components["schemas"]["VariantOut"];
type AssetOut = components["schemas"]["AssetOut"];
type PostUpdate = components["schemas"]["PostUpdate"];

const FIELD_ORDER = ["title", "series_id"];
const ARCHIVED_POST = "Bài đã lưu trữ, chỉ xem. Bấm Khôi phục để sửa tiếp.";
const ARCHIVED_PRODUCT = "Sản phẩm đã lưu trữ, khôi phục trước khi sửa bài.";
const NOT_FOUND = "Không tìm thấy bài viết này.";
const LEAVE_TITLE = "Rời trang khi chưa lưu?";
const LEAVE_TEXT = "Chữ bạn vừa gõ chưa được lưu. Nếu rời đi bây giờ, chữ đó sẽ mất.";

export function postQuery(id: number, postId: number) {
  return {
    queryKey: ["product", id, "posts", postId],
    queryFn: () => unwrap(api.GET("/api/posts/{post_id}", { params: { path: { post_id: postId } } })),
  };
}

export function activeAssetsQuery(id: number) {
  return {
    queryKey: ["product", id, "assets", "active"],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}/assets", { params: { path: { product_id: id }, query: { archived: false } } })),
  };
}

interface MetaValues {
  title: string;
  seriesId: string;
}

function seriesText(seriesId: number | null): string {
  return seriesId === null ? "" : String(seriesId);
}

// The title and series form; it saves on its own button, apart from the variants.
function PostMeta({
  id,
  post,
  locked,
  onDirtyChange,
}: {
  id: number;
  post: PostDetail;
  locked: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const series = useQuery(seriesListQuery(id));
  const [base, setBase] = useState<MetaValues>({ title: post.title, seriesId: seriesText(post.series_id) });
  const [title, setTitle] = useState(post.title);
  const [seriesId, setSeriesId] = useState(seriesText(post.series_id));
  const dirty = title !== base.title || seriesId !== base.seriesId;
  const sending = useRef(false);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  // Fresh data from the server replaces the fields only when nothing is typed here.
  useEffect(() => {
    if (dirty) return;
    const fresh = { title: post.title, seriesId: seriesText(post.series_id) };
    if (fresh.title === base.title && fresh.seriesId === base.seriesId) return;
    setBase(fresh);
    setTitle(fresh.title);
    setSeriesId(fresh.seriesId);
    // Only the server's values trigger a refresh of the fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.title, post.series_id]);

  const save = useMutation({
    mutationFn: (request: { body: PostUpdate; sent: MetaValues }) =>
      unwrap(api.PATCH("/api/posts/{post_id}", { params: { path: { post_id: post.id } }, body: request.body })),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: async (_saved, request) => {
      setBase(request.sent);
      await queryClient.invalidateQueries({ queryKey: ["product", id, "posts"] });
      await queryClient.invalidateQueries({ queryKey: ["product", id, "series"] });
    },
    onError: (error) => focusFirstError("post-meta", FIELD_ORDER, error),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || !dirty || locked) return;
    sending.current = true;
    // Only the fields that changed are sent.
    const body: PostUpdate = {};
    if (title !== base.title) body.title = title;
    if (seriesId !== base.seriesId) body.series_id = seriesId === "" ? null : Number(seriesId);
    save.mutate({ body, sent: { title, seriesId } });
  }

  const failure = save.isError ? splitError(save.error) : null;
  const fields = failure?.fields ?? {};

  return (
    <form className="panel post-meta" noValidate onSubmit={submit}>
      <FormField id="post-meta-title" label="Tiêu đề" error={fields.title}>
        {(control) => (
          <input
            {...control}
            type="text"
            data-testid="post-title"
            readOnly={locked || save.isPending}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
      </FormField>
      <FormField id="post-meta-series" label="Chuỗi" error={fields.series_id}>
        {(control) => (
          <select
            {...control}
            data-testid="post-series"
            disabled={locked || save.isPending}
            value={seriesId}
            onChange={(event) => setSeriesId(event.target.value)}
          >
            <option value="">Không thuộc chuỗi nào</option>
            {(series.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
            {post.series_id !== null && !(series.data ?? []).some((item) => item.id === post.series_id) && (
              <option value={post.series_id}>{post.series_title}</option>
            )}
          </select>
        )}
      </FormField>
      <div className="actions">
        {failure?.message && <p role="alert">{failure.message}</p>}
        <button type="submit" data-testid="post-meta-save" disabled={locked || !dirty || save.isPending}>
          Lưu tiêu đề
        </button>
      </div>
    </form>
  );
}

// Each post gets a fresh editor, so no draft, shown variant or removal memory carries over to another post.
export function PostEditorPage() {
  const id = Number(useParams().id);
  const postId = Number(useParams().postId);
  return <PostEditorView key={`${id}:${postId}`} />;
}

function PostEditorView() {
  const id = Number(useParams().id);
  const postId = Number(useParams().postId);
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const post = useQuery(postQuery(id, postId));
  const assets = useQuery(activeAssetsQuery(id));
  const links = useQuery(linksQuery(id));
  const [metaDirty, setMetaDirty] = useState(false);
  const [variantDirty, setVariantDirty] = useState(false);
  const [addFailure, setAddFailure] = useState<string | null>(null);
  const [addPage, setAddPage] = useState("");
  const [addFrom, setAddFrom] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  // The variant on screen last time, and the ids this person removed, so a vanished one can be told apart.
  // The key of the history entry it was shown at: a new navigation (Back, tab, link) does not keep it.
  const lastShown = useRef<{ variant: VariantOut; navigation: string } | null>(null);
  const removedIds = useRef(new Set<number>());
  const dirty = metaDirty || variantDirty;
  // Read by the blocker at navigation time, so a confirmed removal can leave without the question.
  const metaDirtyRef = useRef(false);
  const variantDirtyRef = useRef(false);
  metaDirtyRef.current = metaDirty;
  variantDirtyRef.current = variantDirty;
  // A change of variant tab keeps the title on screen, so only unsaved variant text asks first there.
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname === nextLocation.pathname
      ? variantDirtyRef.current
      : metaDirtyRef.current || variantDirtyRef.current,
  );
  const onMetaDirty = useCallback((value: boolean) => setMetaDirty(value), []);
  const onVariantDirty = useCallback((value: boolean) => setVariantDirty(value), []);
  const adding = useRef(false);

  const addVariant = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/posts/{post_id}/variants", {
          params: { path: { post_id: postId } },
          body: { fanpage_id: Number(addPage), copy_from: addFrom === "" ? null : Number(addFrom) },
        }),
      ),
    onSettled: () => {
      adding.current = false;
    },
    onSuccess: async (created) => {
      setAddPage("");
      setAddFrom("");
      setAddFailure(null);
      await queryClient.invalidateQueries({ queryKey: ["product", id, "posts"] });
      navigate(`${location.pathname}?ban=${created.id}`);
    },
    onError: (error) => setAddFailure(messageOf(error)),
  });

  const restore = useMutation({
    mutationFn: () => unwrap(api.POST("/api/posts/{post_id}/restore", { params: { path: { post_id: postId } } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["product", id, "posts"] });
      await queryClient.invalidateQueries({ queryKey: ["product", id, "series"] });
    },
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

  if (product.data === undefined) return null;
  if (post.isError && post.data === undefined) {
    return <LoadError message={messageOf(post.error)} onRetry={() => void post.refetch()} />;
  }
  if (post.data === undefined) return <p role="status">Đang tải bài…</p>;
  const data = post.data;
  if (data.product_id !== id) return <p role="alert">{NOT_FOUND}</p>;

  const productArchived = product.data.archived_at !== null;
  const postArchived = data.archived_at !== null;
  const locked = productArchived || postArchived;

  // The variant in the URL; a wrong or missing id opens the first one.
  // A variant that disappeared while open (not removed here) stays on screen with its typed text, marked gone.
  // A version added or renamed elsewhere can change the order, so the one on screen is kept by id, not by position.
  const wanted = Number(params.get("ban"));
  const fromUrl = data.variants.find((item) => item.id === wanted) ?? null;
  const last = lastShown.current;
  const sameNavigation = last !== null && last.navigation === location.key;
  const lastRemoved = sameNavigation && removedIds.current.has(last.variant.id);
  const kept = sameNavigation && !lastRemoved ? (data.variants.find((item) => item.id === last.variant.id) ?? null) : null;
  const vanished = fromUrl === null && sameNavigation && !lastRemoved && kept === null;
  const shown: VariantOut | null =
    fromUrl ?? kept ?? (vanished && last !== null ? last.variant : (data.variants[0] ?? null));
  const gone = vanished;
  if (shown !== null && !gone) lastShown.current = { variant: shown, navigation: location.key };

  const linkedPages = (links.data ?? []).filter(
    (link) => link.fanpage.archived_at === null && !data.variants.some((variant) => variant.fanpage.id === link.fanpage.id),
  );
  const activeAssets: AssetOut[] | undefined = assets.data;

  function openVariant(variantId: number) {
    setParams({ ban: String(variantId) });
  }

  function submitAdd(event: FormEvent) {
    event.preventDefault();
    if (adding.current || addPage === "") return;
    adding.current = true;
    addVariant.mutate();
  }

  function leave() {
    if (blocker.state === "blocked") blocker.proceed();
  }

  function stay() {
    if (blocker.state === "blocked") blocker.reset();
  }

  return (
    <section className="post-editor">
      <p>
        <Link to={`/products/${id}/posts`} data-testid="post-back-list">
          Về danh sách bài
        </Link>
      </p>
      {productArchived && <p className="notice">{ARCHIVED_PRODUCT}</p>}
      {postArchived && (
        <div className="notice">
          <p>{ARCHIVED_POST}</p>
          <button type="button" data-testid="post-restore" disabled={productArchived || restore.isPending} onClick={() => restore.mutate()}>
            Khôi phục
          </button>
          {restore.isError && <p role="alert">{messageOf(restore.error)}</p>}
        </div>
      )}
      {post.isError && <LoadError message={messageOf(post.error)} onRetry={() => void post.refetch()} />}
      <h1 className="wrap">{data.title}</h1>
      <PostMeta id={id} post={data} locked={locked} onDirtyChange={onMetaDirty} />

      <nav className="tabs" aria-label="Fanpage">
        {data.variants.map((variant) => (
          <button
            key={variant.id}
            type="button"
            className="secondary"
            data-testid="post-variant-tab"
            aria-current={shown?.id === variant.id ? "page" : undefined}
            onClick={() => openVariant(variant.id)}
          >
            {variant.fanpage.name}: {STATUS_TEXT[variant.status]}
          </button>
        ))}
      </nav>

      {shown && (
        <VariantEditor
          key={shown.id}
          productId={id}
          postId={postId}
          variantId={shown.id}
          variant={shown}
          gone={gone}
          locked={locked}
          activeAssets={activeAssets}
          assetsError={assets.isError ? assets.error : null}
          onRetryAssets={() => void assets.refetch()}
          onDirtyChange={onVariantDirty}
          onRemoved={(removedId) => {
            removedIds.current.add(removedId);
            variantDirtyRef.current = false;
            navigate(location.pathname);
          }}
        />
      )}
      {data.variants.length === 0 && <p>Bài này chưa có bản nào.</p>}

      {!locked && (
        <section className="panel add-variant">
          <h2>Thêm bản</h2>
          {links.data === undefined ? (
            links.isError ? (
              <LoadError message={messageOf(links.error)} onRetry={() => void links.refetch()} />
            ) : (
              <p role="status">Đang tải fanpage…</p>
            )
          ) : linkedPages.length === 0 ? (
            <p>Không còn fanpage nào chưa có bản. Hãy gắn thêm fanpage ở tab Fanpage.</p>
          ) : (
            <form noValidate onSubmit={submitAdd}>
              <FormField id="variant-add-page" label="Fanpage">
                {(control) => (
                  <select {...control} data-testid="variant-add-page" value={addPage} onChange={(event) => setAddPage(event.target.value)}>
                    <option value="">Chọn fanpage</option>
                    {linkedPages.map((link) => (
                      <option key={link.fanpage.id} value={link.fanpage.id}>
                        {link.fanpage.name}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
              <FormField id="variant-add-from" label="Nội dung ban đầu">
                {(control) => (
                  <select {...control} data-testid="variant-add-from" value={addFrom} onChange={(event) => setAddFrom(event.target.value)}>
                    <option value="">Bản trống</option>
                    {data.variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        Chép từ {variant.fanpage.name}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
              {addFailure && <p role="alert">{addFailure}</p>}
              <button type="submit" data-testid="variant-add-submit" disabled={addPage === "" || addVariant.isPending}>
                Thêm bản
              </button>
            </form>
          )}
        </section>
      )}

      <dialog ref={dialogRef} className="leave-dialog" aria-labelledby="post-leave-title" onCancel={(event) => { event.preventDefault(); stay(); }}>
        <h2 id="post-leave-title">{LEAVE_TITLE}</h2>
        <p>{LEAVE_TEXT}</p>
        <div className="actions">
          <button type="button" className="secondary" data-testid="post-leave-stay" onClick={stay}>
            Ở lại
          </button>
          <button type="button" data-testid="post-leave-discard" onClick={leave}>
            Bỏ thay đổi
          </button>
        </div>
      </dialog>
    </section>
  );
}
