import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, messageOf, unwrap } from "../api/client";
import type { components } from "../api/schema";
import { formatTime } from "../lib/time";
import { LoadError } from "./LoadError";

type RevisionOut = components["schemas"]["RevisionOut"];

export function revisionsQuery(variantId: number) {
  return {
    queryKey: ["variant", variantId, "revisions"],
    queryFn: () =>
      unwrap(api.GET("/api/variants/{variant_id}/revisions", { params: { path: { variant_id: variantId } } })),
  };
}

interface VariantHistoryProps {
  open: boolean;
  variantId: number;
  canReuse: boolean;
  onReuse: (revision: RevisionOut) => void;
  onClose: () => void;
}

// Earlier texts of one variant, newest first. Reusing one only fills the form; nothing is saved.
export function VariantHistory({ open, variantId, canReuse, onReuse, onClose }: VariantHistoryProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const revisions = useQuery({ ...revisionsQuery(variantId), enabled: open });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const list = revisions.data ?? [];

  return (
    <dialog ref={dialogRef} className="history-dialog" aria-labelledby="history-title" onClose={onClose}>
      <h2 id="history-title">Lịch sử sửa</h2>
      {revisions.isPending && open ? (
        <p role="status">Đang tải lịch sử…</p>
      ) : revisions.data === undefined ? (
        revisions.isError && <LoadError message={messageOf(revisions.error)} onRetry={() => void revisions.refetch()} />
      ) : list.length === 0 ? (
        <p>Chưa có lần sửa nào.</p>
      ) : (
        <ol className="history-list">
          {list.map((revision) => (
            <li key={revision.id} className="history-row">
              <p className="label">
                {formatTime(revision.created_at)} · {revision.source === "mcp" ? "do Claude viết" : "do bạn viết"}
              </p>
              {revision.chosen_hook && <p className="wrap">Câu mở đầu: {revision.chosen_hook}</p>}
              <p className="multiline">{revision.body}</p>
              {canReuse && (
                <button type="button" className="secondary" data-testid="history-reuse" onClick={() => onReuse(revision)}>
                  Dùng lại bản này
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="actions">
        <button type="button" className="secondary" data-testid="history-close" onClick={onClose}>
          Đóng
        </button>
      </div>
    </dialog>
  );
}
