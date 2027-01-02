import type { components } from "../api/schema";
import { moveAsset, toggleAsset, type VariantForm } from "./variantForm";

type AssetOut = components["schemas"]["AssetOut"];

interface VariantAssetsProps {
  form: VariantForm;
  assetById: Map<number, AssetOut>;
  readOnly: boolean;
  error: string | undefined;
  onEdit: (next: VariantForm) => void;
  onOpenPicker: () => void;
}

// The files attached to the variant, in order, with move, remove and the picker button.
export function VariantAssets({ form, assetById, readOnly, error, onEdit, onOpenPicker }: VariantAssetsProps) {
  return (
    <fieldset className="assets">
      <legend>Tài nguyên</legend>
      {form.assetIds.length === 0 ? (
        <p className="label">Chưa chọn tài nguyên nào.</p>
      ) : (
        <ol className="asset-strip">
          {form.assetIds.map((assetId, index) => {
            const asset = assetById.get(assetId);
            const archived = asset?.archived_at != null;
            return (
              <li key={assetId} className="asset-thumb">
                {asset?.type === "image" ? (
                  <img src={`/api/assets/${assetId}/file`} alt={asset.original_name} />
                ) : (
                  <span className="asset-video">Video</span>
                )}
                <span className="wrap">{asset?.original_name ?? `Tài nguyên ${assetId}`}</span>
                {archived && <span className="badge">Đã lưu trữ</span>}
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    data-testid="asset-item-up"
                    disabled={readOnly || index === 0}
                    onClick={() => onEdit(moveAsset(form, index, -1))}
                  >
                    Lên
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    data-testid="asset-item-down"
                    disabled={readOnly || index === form.assetIds.length - 1}
                    onClick={() => onEdit(moveAsset(form, index, 1))}
                  >
                    Xuống
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    data-testid="asset-item-remove"
                    disabled={readOnly}
                    onClick={() => onEdit(toggleAsset(form, assetId))}
                  >
                    Bỏ
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {error && <p role="alert" className="field-error">{error}</p>}
      <button type="button" className="secondary" data-testid="asset-picker-open" disabled={readOnly} onClick={onOpenPicker}>
        Chọn tài nguyên
      </button>
    </fieldset>
  );
}
