import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { api, messageOf, unwrap } from "../api/client";
import { formatTime } from "../lib/time";
import { productQuery } from "../pages/ProductPage";
import { LoadError } from "./LoadError";
import { ProfileView } from "./ProfileView";

export function ProfileHistory() {
  const id = Number(useParams().id);
  const [open, setOpen] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);
  const product = useQuery(productQuery(id));
  const archived = Boolean(product.data?.archived_at);
  const versions = useQuery({
    queryKey: ["product", id, "profile", "versions"],
    queryFn: () => unwrap(api.GET("/api/products/{product_id}/profile/versions", { params: { path: { product_id: id } } })),
  });

  const failure = versions.isError ? (
    <LoadError message={messageOf(versions.error)} onRetry={() => void versions.refetch()} />
  ) : null;
  if (versions.data === undefined) {
    return failure ?? <p role="status">Đang tải phiên bản…</p>;
  }

  const items = versions.data;
  return (
    <section className="profile-history">
      {failure}
      {notice !== null && (
        <p role={notice.failed ? "alert" : "status"}>{notice.text}</p>
      )}
      {items.length === 0 ? (
        <p>Chưa có phiên bản nào. Áp dụng nháp ở tab Hồ sơ để tạo phiên bản 1.</p>
      ) : (
        <ol className="version-list" aria-label="Các phiên bản">
          {items.map((version) => {
            const isOpen = open === version.id;
            return (
              <li key={version.id} className="version-item">
                <div className="version-head">
                  <strong>Phiên bản {version.version}</strong>
                  <span className="muted">{version.source === "mcp" ? "do Claude đề xuất" : "do bạn soạn"}</span>
                  {version.status === "active" && <span className="badge">Đang dùng</span>}
                  <span className="muted">
                    {version.applied_at === null ? "" : `Áp dụng ${formatTime(version.applied_at)}`}
                  </span>
                  <div className="actions">
                    {isOpen ? (
                      <button type="button" className="secondary" data-testid="version-close" onClick={() => setOpen(null)}>
                        Đóng
                      </button>
                    ) : (
                      <button type="button" className="secondary" data-testid="version-open" onClick={() => setOpen(version.id)}>
                        Xem
                      </button>
                    )}
                    {version.status === "old" && (
                      <RestoreButton
                        productId={id}
                        versionNumber={version.version ?? 0}
                        disabled={archived}
                        onDone={setNotice}
                      />
                    )}
                  </div>
                </div>
                {isOpen && <ProfileView content={version.content} />}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// Restoring creates a new active version; the current draft is not touched.
function RestoreButton({
  productId,
  versionNumber,
  disabled,
  onDone,
}: {
  productId: number;
  versionNumber: number;
  disabled: boolean;
  onDone: (notice: { text: string; failed: boolean }) => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function restore() {
    setBusy(true);
    try {
      const result = await unwrap(
        api.POST("/api/products/{product_id}/profile/versions/{version}/restore", {
          params: { path: { product_id: productId, version: versionNumber } },
        }),
      );
      onDone({ text: `Đã khôi phục thành phiên bản ${result.version ?? ""}.`, failed: false });
      await queryClient.invalidateQueries({ queryKey: ["product", productId, "profile"] });
    } catch (error) {
      onDone({ text: messageOf(error), failed: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" data-testid="version-restore" disabled={busy || disabled} onClick={() => void restore()}>
      Khôi phục
    </button>
  );
}
