"use client";

import Link from "next/link";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import type { FormState } from "../../lib/messages";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name?: string; hint?: string; error?: string };

// A label with its input under it, as in the confirmed mockup. The hint and the error follow the label.
export function Field({ label, hint, error, ...input }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <label className="s-label">
        {label}
        <input className="s-input" aria-invalid={error ? true : undefined} aria-describedby={described} {...input} />
      </label>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {error && <span id={`${id}-error`} className="s-field-error">{error}</span>}
    </>
  );
}

// A label with its field under it, then its hint, as in the mockup's forms. The hint is outside the label so
// it describes the field instead of becoming part of its name. children gets the ids that describe it.
export function Labeled({ label, hint, error, children }: {
  label: string;
  hint?: string;
  error?: string;
  children: (described: string | undefined) => ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <label className="s-label" data-hinted={hint ? true : undefined}>
        {label}
        {children(described)}
      </label>
      {hint && <small id={`${id}-hint`} className="s-field-hint">{hint}</small>}
      {error && <span id={`${id}-error`} className="s-field-error">{error}</span>}
    </>
  );
}

// The six-digit code: one input over six cells. The label is for screen readers; the title above
// already says what the code is.
export function CodeCells({ label, name, error }: { label: string; name: string; error?: string }) {
  const id = useId();
  const [value, setValue] = useState("");
  const active = Math.min(value.length, 5);
  return (
    <>
      <div className="s-code" data-invalid={error ? true : undefined}>
        <label htmlFor={id} className="sr-only">{label}</label>
        <div className="s-code-cells" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} data-active={index === active}>{value[index] ?? ""}</span>
          ))}
        </div>
        <input
          id={id} name={name} className="s-code-input" value={value} required inputMode="numeric"
          autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 6))}
          onFocus={(event) => event.currentTarget.select()}
        />
      </div>
      {error && <span id={`${id}-error`} className="s-field-error">{error}</span>}
    </>
  );
}

export function Notice({ state }: { state: FormState }) {
  if (!state.error) return null;
  return (
    <p role="alert" className="s-notice">
      {state.error}
      {state.loginHint && <> <Link href="/login">로그인하러 가기</Link></>}
    </p>
  );
}

export function Submit({ pending, idle, busy, disabled, children }: {
  pending: boolean;
  idle: string;
  busy: string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button type="submit" className="s-cta" disabled={pending || disabled}>
      {pending ? busy : idle}
      {children}
    </button>
  );
}

// A text link for something that does not exist yet, such as password reset (#143, #183): pressing it
// says so under the link instead of leading nowhere.
export function NotYet({ label, message, describe }: { label: string; message: string; describe?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button type="button" className="s-link" aria-label={describe} onClick={() => setShown(true)}>{label}</button>
      {shown && <span role="status" className="s-status">{message}</span>}
    </>
  );
}
