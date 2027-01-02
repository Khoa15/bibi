import type { components } from "../api/schema";
import { previewOf, type VariantForm } from "./variantForm";

type VariantOut = components["schemas"]["VariantOut"];

const CONFLICT_TEXT = "Chữ này đã thay đổi từ lúc bạn mở, do Claude hoặc tab khác. Chữ bạn đang gõ vẫn còn nguyên.";

interface VariantConflictProps {
  conflict: VariantOut;
  form: VariantForm;
  asking: boolean;
  busy: boolean;
  locked: boolean;
  onAsk: () => void;
  onUseLatest: () => void;
  onKeepMine: () => void;
}

// The server has a newer text while this person has typed changes: both texts are shown, nothing is lost.
export function VariantConflict({ conflict, form, asking, busy, locked, onAsk, onUseLatest, onKeepMine }: VariantConflictProps) {
  return (
    <div className="notice conflict" role="alert">
      <p>{CONFLICT_TEXT}</p>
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
          </div>
          <div>
            <h3>Bản mới</h3>
            <p className="multiline">{conflict.text}</p>
          </div>
        </div>
      )}
    </div>
  );
}
