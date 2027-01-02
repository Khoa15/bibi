import { useEffect, useRef } from "react";
import { messageOf } from "../api/client";
import type { components } from "../api/schema";
import { LoadError } from "./LoadError";
import { MAX_ASSETS } from "./variantForm";

type AssetOut = components["schemas"]["AssetOut"];

interface AssetPickerProps {
  open: boolean;
  // Undefined while the list loads.
  assets: AssetOut[] | undefined;
  error: unknown;
  onRetry: () => void;
  selected: number[];
  onToggle: (assetId: number) => void;
  onClose: () => void;
}

// Lists the product's active assets with a thumbnail; a click adds or removes one, up to ten.
export function AssetPicker({ open, assets, error, onRetry, selected, onToggle, onClose }: AssetPickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={dialogRef} className="asset-picker" aria-labelledby="asset-picker-title" onClose={onClose}>
      <h2 id="asset-picker-title">Chọn tài nguyên</h2>
      <p className="label">
        Đã chọn {selected.length} trên {MAX_ASSETS}. Bấm một tài nguyên để thêm hoặc bỏ.
      </p>
      {assets === undefined ? (
        error ? (
          <LoadError message={messageOf(error)} onRetry={onRetry} />
        ) : (
          <p role="status">Đang tải tài nguyên…</p>
        )
      ) : assets.length === 0 ? (
        <p>Sản phẩm chưa có tài nguyên nào đang dùng.</p>
      ) : (
        <ul className="picker-list">
          {assets.map((asset) => {
            const isOn = selected.includes(asset.id);
            const full = !isOn && selected.length >= MAX_ASSETS;
            return (
              <li key={asset.id}>
                <button
                  type="button"
                  className="secondary"
                  data-testid="asset-picker-item"
                  aria-pressed={isOn}
                  disabled={full}
                  onClick={() => onToggle(asset.id)}
                >
                  {asset.type === "image" ? (
                    <img src={`/api/assets/${asset.id}/file`} alt="" width={120} height={80} />
                  ) : (
                    <video src={`/api/assets/${asset.id}/file`} preload="metadata" muted width={120} height={80} />
                  )}
                  <span>
                    {isOn ? "Đã chọn: " : ""}
                    {asset.original_name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions">
        <button type="button" data-testid="asset-picker-done" onClick={onClose}>
          Xong
        </button>
      </div>
    </dialog>
  );
}
