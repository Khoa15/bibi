import type { components } from "../api/schema";
import { DIFF_TEXT, KIND_LABELS, differencesOf, previewOf, updateOf, type DiffPart, type VariantForm } from "./variantForm";

type VariantOut = components["schemas"]["VariantOut"];

const CONFLICT_TEXT = "Chữ này đã thay đổi từ lúc bạn mở, do Claude hoặc tab khác. Chữ bạn đang gõ vẫn còn nguyên.";

interface VariantConflictProps {
  conflict: VariantOut;
  form: VariantForm;
  assetNames: Map<number, string>;
  asking: boolean;
  busy: boolean;
  locked: boolean;
  onAsk: () => void;
  onUseLatest: () => void;
  onKeepMine: () => void;
}

// One side of the comparison, only for the parts that differ.
interface Side {
  type: VariantOut["type"];
  hooks: string[];
  chosen: string | null;
  assets: string[];
}

function DiffParts({ parts, side }: { parts: DiffPart[]; side: Side }) {
  if (parts.length === 0) return null;
  return (
    <ul className="diff-parts">
      {parts.includes("type") && (
        <li>
          <strong>Loại bài:</strong> {KIND_LABELS[side.type]}
        </li>
      )}
      {parts.includes("hooks") && (
        <li>
          <strong>Câu mở đầu:</strong>
          {side.hooks.length === 0 ? " không có" : (
            <ol>
              {side.hooks.map((hook, index) => (
                <li key={index}>
                  {hook}
                  {hook === side.chosen ? " (đang chọn)" : ""}
                </li>
              ))}
            </ol>
          )}
        </li>
      )}
      {parts.includes("assets") && (
        <li>
          <strong>Tài nguyên:</strong> {side.assets.length === 0 ? "không có" : side.assets.join(", ")}
        </li>
      )}
    </ul>
  );
}

// The server has a newer text while this person has typed changes: both texts are shown, nothing is lost.
export function VariantConflict({
  conflict,
  form,
  assetNames,
  asking,
  busy,
  locked,
  onAsk,
  onUseLatest,
  onKeepMine,
}: VariantConflictProps) {
  const parts = differencesOf(form, conflict);
  const saved = updateOf(form, 0);
  const mine: Side = {
    type: form.type,
    hooks: saved.hooks,
    chosen: saved.chosen_hook ?? null,
    assets: form.assetIds.map((id) => assetNames.get(id) ?? `Tài nguyên ${id}`),
  };
  const latest: Side = {
    type: conflict.type,
    hooks: conflict.hooks,
    chosen: conflict.chosen_hook,
    assets: conflict.assets.map((asset) => asset.original_name),
  };
  return (
    <div className="notice conflict" role="alert">
      <p>{CONFLICT_TEXT}</p>
      {parts.length > 0 && <p>{`Bản mới khác ở: ${parts.map((part) => DIFF_TEXT[part]).join(", ")}`}</p>}
      {conflict.status === "approved" && <p>Bản mới đã được duyệt, không lưu được. Chép chữ của bạn trước khi làm gì khác.</p>}
      <div className="actions">
        <button type="button" className="secondary" data-testid="conflict-view-latest" onClick={onAsk}>
          Xem bản mới
        </button>
        {asking && (
          <button type="button" className="secondary" data-testid="conflict-use-latest" onClick={onUseLatest}>
            Dùng bản mới
          </button>
        )}
        <button
          type="button"
          data-testid="conflict-keep-mine"
          disabled={conflict.status === "approved" || busy || locked}
          onClick={onKeepMine}
        >
          Giữ chữ của tôi và lưu lại
        </button>
      </div>
      {asking && (
        <div className="compare">
          <div>
            <h3>Chữ của bạn</h3>
            <p className="multiline">{previewOf(form)}</p>
            <DiffParts parts={parts} side={mine} />
          </div>
          <div>
            <h3>Bản mới</h3>
            <p className="multiline">{conflict.text}</p>
            <DiffParts parts={parts} side={latest} />
          </div>
        </div>
      )}
    </div>
  );
}
