import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import { FormField, focusFirstError, splitError, type FieldErrors } from "../components/FormField";
import { LoadError } from "../components/LoadError";

const CREATE_ORDER = ["name", "description", "url"];
const EMPTY_ACTIVE = "Chưa có sản phẩm nào. Bấm Tạo sản phẩm để bắt đầu.";

export function ProductsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");

  const products = useQuery({
    queryKey: ["products", archived ? "archived" : "active"],
    queryFn: () => unwrap(api.GET("/api/products", { params: { query: { archived } } })),
  });

  // A ref, not isPending: the state lags one render, so a double click would send two requests.
  const sending = useRef(false);
  const create = useMutation({
    mutationFn: () => unwrap(api.POST("/api/products", { body: { name, description, url } })),
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: (product) => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void navigate(`/products/${product.id}`);
    },
    onError: (error) => focusFirstError("product-create", CREATE_ORDER, error),
  });

  const restore = useMutation({
    mutationFn: (id: number) => unwrap(api.POST("/api/products/{product_id}/restore", { params: { path: { product_id: id } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    create.mutate();
  }

  function cancelCreate() {
    create.reset();
    setName("");
    setDescription("");
    setUrl("");
    setCreating(false);
  }

  const fields: FieldErrors = create.isError ? splitError(create.error).fields : {};
  const message = create.isError ? splitError(create.error).message : null;

  return (
    <section>
      <h1>Sản phẩm</h1>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Lọc sản phẩm">
          <button
            type="button"
            aria-pressed={!archived}
            data-testid="products-filter-active"
            onClick={() => setArchived(false)}
          >
            Đang dùng
          </button>
          <button
            type="button"
            aria-pressed={archived}
            data-testid="products-filter-archived"
            onClick={() => setArchived(true)}
          >
            Đã lưu trữ
          </button>
        </div>
        {!creating && (
          <button type="button" data-testid="product-create-open" onClick={() => setCreating(true)}>
            Tạo sản phẩm
          </button>
        )}
      </div>

      {creating && (
        <form className="panel" noValidate onSubmit={submit}>
          <h2>Sản phẩm mới</h2>
          <FormField id="product-create-name" label="Tên sản phẩm" error={fields.name}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="product-create-name"
                readOnly={create.isPending}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </FormField>
          <FormField id="product-create-description" label="Mô tả" error={fields.description}>
            {(control) => (
              <textarea
                {...control}
                rows={3}
                data-testid="product-create-description"
                readOnly={create.isPending}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </FormField>
          <FormField id="product-create-url" label="Link" error={fields.url}>
            {(control) => (
              <input
                {...control}
                type="text"
                data-testid="product-create-url"
                readOnly={create.isPending}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            )}
          </FormField>
          <div className="actions">
            {message && <p role="alert">{message}</p>}
            <button type="submit" data-testid="product-create-submit" disabled={create.isPending}>
              Tạo
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="product-create-cancel"
              disabled={create.isPending}
              onClick={cancelCreate}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {products.isError && products.data !== undefined && (
        <LoadError message={messageOf(products.error)} onRetry={() => void products.refetch()} />
      )}
      {products.isPending ? (
        <p role="status">Đang tải danh sách…</p>
      ) : products.data === undefined ? (
        <LoadError message={messageOf(products.error)} onRetry={() => void products.refetch()} />
      ) : products.data.length === 0 ? (
        <p>{archived ? "Chưa có sản phẩm nào được lưu trữ." : EMPTY_ACTIVE}</p>
      ) : (
        <ul className="item-list">
          {products.data.map((product) => (
            <li key={product.id} className="item-row">
              <Link to={`/products/${product.id}`} data-testid="product-row-link" className="wrap">
                {product.name}
              </Link>
              {archived && (
                <button
                  type="button"
                  className="secondary"
                  data-testid="product-row-restore"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(product.id)}
                >
                  Khôi phục
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {restore.isError && <p role="alert">{messageOf(restore.error)}</p>}
    </section>
  );
}
