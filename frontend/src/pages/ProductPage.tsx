import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useParams } from "react-router";
import { ApiError, api, messageOf, unwrap } from "../api/client";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";
import type { components } from "../api/schema";

type ProductUpdate = components["schemas"]["ProductUpdate"];

const EDIT_ORDER = ["name", "description", "url"];

export function productQuery(id: number) {
  return {
    queryKey: ["product", id],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}", { params: { path: { product_id: id } } })),
  };
}

export function ProductPage() {
  const { id = "" } = useParams();
  if (!/^\d+$/.test(id)) return <Missing message="Mã sản phẩm không hợp lệ." />;
  return <ProductView key={id} id={Number(id)} />;
}

function Missing({ message }: { message: string }) {
  return (
    <section>
      <h1>Sản phẩm</h1>
      <p>{message}</p>
      <Link to="/products" data-testid="product-back-list">
        Về danh sách sản phẩm
      </Link>
    </section>
  );
}

function ProductView({ id }: { id: number }) {
  const queryClient = useQueryClient();
  const product = useQuery(productQuery(id));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["product", id] }),
    ]);

  const update = useMutation({
    mutationFn: (body: ProductUpdate) =>
      unwrap(api.PATCH("/api/products/{product_id}", { params: { path: { product_id: id } }, body })),
    onSuccess: async () => {
      await refresh();
      setEditing(false);
    },
    onError: (error) => focusFirstError("product-edit", EDIT_ORDER, error),
  });

  const archive = useMutation({
    mutationFn: () => unwrap(api.POST("/api/products/{product_id}/archive", { params: { path: { product_id: id } } })),
    onSuccess: refresh,
  });

  const restore = useMutation({
    mutationFn: () => unwrap(api.POST("/api/products/{product_id}/restore", { params: { path: { product_id: id } } })),
    onSuccess: refresh,
  });

  if (product.isPending) {
    return (
      <section>
        <p role="status">Đang tải sản phẩm…</p>
      </section>
    );
  }

  // Only a load with no data yet replaces the page. A failed refetch keeps the form and its text mounted.
  if (product.data === undefined) {
    if (product.error instanceof ApiError && product.error.code === "not_found") {
      return <Missing message="Không tìm thấy sản phẩm này." />;
    }
    return (
      <section>
        <LoadError message={messageOf(product.error)} onRetry={() => void product.refetch()} />
      </section>
    );
  }

  const current = product.data;
  const archived = current.archived_at !== null;
  const fields: FieldErrors = update.isError ? splitError(update.error).fields : {};
  const message = update.isError ? splitError(update.error).message : null;

  function openEdit() {
    setName(current.name);
    setDescription(current.description ?? "");
    setUrl(current.url ?? "");
    update.reset();
    setEditing(true);
  }

  function cancelEdit() {
    update.reset();
    setEditing(false);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (update.isPending) return;
    const body: ProductUpdate = {};
    if (name !== current.name) body.name = name;
    if (description !== (current.description ?? "")) body.description = description;
    if (url !== (current.url ?? "")) body.url = url;
    if (Object.keys(body).length === 0) {
      setEditing(false);
      return;
    }
    update.mutate(body);
  }

  return (
    <section>
      <h1>{current.name}</h1>
      {product.isError && (
        <LoadError message={messageOf(product.error)} onRetry={() => void product.refetch()} />
      )}
      {archived && <p className="notice">Sản phẩm này đã được lưu trữ. Khôi phục để sửa hoặc gắn fanpage.</p>}

      {editing ? (
        <form className="panel" noValidate onSubmit={save}>
          <FormField id="product-edit-name" label="Tên sản phẩm" error={fields.name}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="product-edit-name"
                readOnly={update.isPending}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </FormField>
          <FormField id="product-edit-description" label="Mô tả" error={fields.description}>
            {(control) => (
              <textarea
                {...control}
                rows={3}
                data-testid="product-edit-description"
                readOnly={update.isPending}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </FormField>
          <FormField id="product-edit-url" label="Link" error={fields.url}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="product-edit-url"
                readOnly={update.isPending}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            )}
          </FormField>
          <div className="actions">
            {message && <p role="alert">{message}</p>}
            <button type="submit" data-testid="product-edit-save" disabled={update.isPending}>
              Lưu
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="product-edit-cancel"
              disabled={update.isPending}
              onClick={cancelEdit}
            >
              Hủy
            </button>
          </div>
        </form>
      ) : (
        <div className="product-summary">
          {current.description && <p className="multiline">{current.description}</p>}
          {current.url && (
            <a
              href={current.url}
              target="_blank"
              rel="noopener noreferrer"
              className="wrap"
              data-testid="product-url-link"
            >
              {current.url}
            </a>
          )}
          <div className="actions">
            <button type="button" className="secondary" data-testid="product-edit" disabled={archived} onClick={openEdit}>
              Sửa
            </button>
            {archived ? (
              <button
                type="button"
                data-testid="product-restore"
                disabled={restore.isPending}
                onClick={() => restore.mutate()}
              >
                Khôi phục
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                data-testid="product-archive"
                disabled={archive.isPending}
                onClick={() => archive.mutate()}
              >
                Lưu trữ
              </button>
            )}
          </div>
          {(archive.isError || restore.isError) && (
            <p role="alert">{messageOf(archive.error ?? restore.error)}</p>
          )}
        </div>
      )}

      <nav className="tabs" aria-label="Mục của sản phẩm">
        <NavLink to={`/products/${id}`} end data-testid="product-tab-profile">
          Hồ sơ
        </NavLink>
        <NavLink to={`/products/${id}/fanpages`} data-testid="product-tab-fanpages">
          Fanpage
        </NavLink>
        <NavLink to={`/products/${id}/versions`} data-testid="product-tab-versions">
          Phiên bản
        </NavLink>
        <NavLink to={`/products/${id}/ideas`} data-testid="product-tab-ideas">
          Ý tưởng
        </NavLink>
        <NavLink to={`/products/${id}/series`} data-testid="product-tab-series">
          Chuỗi bài
        </NavLink>
        <NavLink to={`/products/${id}/posts`} data-testid="product-tab-posts">
          Bài viết
        </NavLink>
        <NavLink to={`/products/${id}/assets`} data-testid="product-tab-assets">
          Tài nguyên
        </NavLink>
      </nav>
      <Outlet />
    </section>
  );
}
