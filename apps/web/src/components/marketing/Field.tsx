import type { ReactNode } from "react";

/**
 * A labelled field of the public site: label, what is expected, the control, what is wrong.
 * The hint and the error are both tied to the control, so they are read out with it.
 */
export function Field({
  id,
  label,
  hint,
  error,
  value,
  onChange,
  end,
  rows,
  ...input
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  /** A control that lives inside the field, such as the one that shows a password. */
  end?: ReactNode;
  /** Given, the control is a text area. */
  rows?: number;
  name?: string;
  type?: string;
  required?: boolean;
  minLength?: number;
  placeholder?: string;
  autoComplete?: string;
  spellCheck?: boolean;
}) {
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  const shared = {
    ...input,
    id,
    value,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": described || undefined,
  };
  return (
    <div className="st-field">
      <div className="st-field-head">
        <label htmlFor={id}>{label}</label>
        {hint ? <span id={`${id}-hint`}>{hint}</span> : null}
      </div>
      <div className="st-control">
        {rows ? (
          <textarea {...shared} rows={rows} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <input {...shared} onChange={(event) => onChange(event.target.value)} />
        )}
        {end}
      </div>
      {error ? (
        <p id={`${id}-error`} className="st-field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
