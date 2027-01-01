import type { ReactNode } from "react";
import { ApiError, messageOf } from "../api/client";

export type FieldErrors = Record<string, string>;

export interface ControlProps {
  id: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
}

interface FormFieldProps {
  id: string;
  label: string;
  error?: string;
  children: (control: ControlProps) => ReactNode;
}

// The control is passed in, so each field keeps its test id written out in its own file.
export function FormField({ id, label, error, children }: FormFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? errorId : undefined,
      })}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

// A validation_error keeps its messages beside their fields; any other error is one message for the form.
export function splitError(error: unknown): { fields: FieldErrors; message: string | null } {
  if (error instanceof ApiError && error.code === "validation_error") {
    const fields = error.details?.fields;
    if (typeof fields === "object" && fields !== null && Object.keys(fields).length > 0) {
      return { fields: fields as FieldErrors, message: null };
    }
  }
  return { fields: {}, message: messageOf(error) };
}

// Moves focus to the first field, in display order, that the server rejected.
export function focusFirstError(prefix: string, order: string[], error: unknown): void {
  const { fields } = splitError(error);
  const first = order.find((name) => fields[name] !== undefined);
  if (first !== undefined) document.getElementById(`${prefix}-${first}`)?.focus();
}
