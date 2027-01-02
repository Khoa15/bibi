import { MAX_HOOKS, addHook, removeHook, setHook, type VariantForm } from "./variantForm";

interface VariantHooksProps {
  form: VariantForm;
  readOnly: boolean;
  // Server messages by field path: "hooks.2" for row 3, "chosen_hook" for the pick.
  errors: Record<string, string>;
  notice: string | null;
  onEdit: (next: VariantForm) => void;
  onClearNotice: () => void;
}

// The hooks: up to ten lines, one of them picked to lead the post.
export function VariantHooks({ form, readOnly, errors, notice, onEdit, onClearNotice }: VariantHooksProps) {
  return (
    <fieldset className="hooks">
      <legend>Câu mở đầu</legend>
      {notice && <p role="alert">{notice}</p>}
      {errors.hooks && <p role="alert" className="field-error">{errors.hooks}</p>}
      {errors.chosen_hook && <p role="alert" className="field-error">{errors.chosen_hook}</p>}
      <ul className="hook-list">
        {form.hooks.map((hook, index) => (
          <li key={index} className="hook-row">
            <label className="pick">
              <input
                type="radio"
                name="hook-pick"
                data-testid="hook-pick"
                checked={form.picked === index}
                disabled={readOnly}
                onChange={() => onEdit({ ...form, picked: index })}
              />
              Chọn
            </label>
            <input
              type="text"
              aria-label={`Câu mở đầu ${index + 1}`}
              aria-invalid={errors[`hooks.${index}`] ? true : undefined}
              data-testid="hook-text"
              readOnly={readOnly}
              value={hook}
              onChange={(event) => onEdit(setHook(form, index, event.target.value))}
            />
            <button
              type="button"
              className="secondary"
              data-testid="hook-remove"
              disabled={readOnly}
              onClick={() => {
                onClearNotice();
                onEdit(removeHook(form, index));
              }}
            >
              Bỏ
            </button>
            {errors[`hooks.${index}`] && (
              <p role="alert" className="field-error">
                Câu mở đầu {index + 1}: {errors[`hooks.${index}`]}
              </p>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="secondary"
        data-testid="hook-add"
        disabled={readOnly || form.hooks.length >= MAX_HOOKS}
        onClick={() => onEdit(addHook(form))}
      >
        Thêm câu mở đầu
      </button>
    </fieldset>
  );
}
