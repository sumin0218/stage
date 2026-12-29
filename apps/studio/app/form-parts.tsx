"use client";

import Link from "next/link";
import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { FormState } from "../lib/messages";

// `optional` adds "(선택)" after the label, drawn lighter so it reads as a note. Screen readers still
// hear "이름 (선택)".
function Optional() {
  return <span className="field-optional">{" (선택)"}</span>;
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; optional?: boolean; hint?: string; error?: string };

export function Field({ label, optional, hint, error, ...input }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}{optional && <Optional />}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={described} {...input} />
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  name: string;
  optional?: boolean;
  hint?: string;
  error?: string;
};

export function TextArea({ label, optional, hint, error, ...textarea }: TextAreaProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}{optional && <Optional />}</label>
      <textarea id={id} aria-invalid={error ? true : undefined} aria-describedby={described} {...textarea} />
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  optional?: boolean;
  hint?: string;
  error?: string;
};

// One of many options, such as a member of the club, as a native select.
export function SelectField({ label, optional, hint, error, options, ...select }: SelectProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}{optional && <Optional />}</label>
      <select id={id} aria-invalid={error ? true : undefined} aria-describedby={described} {...select}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

// A six-digit code as one input, so typing, pasting and one-time-code autofill work as usual. The
// digits are drawn in six cells behind the input; the label stays for screen readers only, since the
// card title above says what the code is.
export function CodeField({ label, name, error }: { label: string; name: string; error?: string }) {
  const id = useId();
  const [value, setValue] = useState("");
  const active = Math.min(value.length, 5);
  return (
    <div className="field">
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="code-field" data-invalid={error ? true : undefined}>
        <div className="code-cells" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className={index === active ? "code-cell is-active" : "code-cell"}>{value[index] ?? ""}</span>
          ))}
        </div>
        <input
          id={id} name={name} className="code-input" value={value} required inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 6))}
          onFocus={(event) => event.currentTarget.select()}
        />
      </div>
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

interface Choice {
  value: string;
  label: ReactNode;
  hint?: string;
}

type ChoicesProps = {
  legend: string;
  name: string;
  choices: Choice[];
  defaultValue?: string;
  required?: boolean;
  // A disabled group is not sent with the form.
  disabled?: boolean;
  // Short choices, such as colors, two to a row.
  columns?: 1 | 2;
  hint?: string;
  error?: string;
};

// One of a few options, as radio buttons in a fieldset. Arrow keys move between them.
export function Choices({ legend, name, choices, defaultValue, required, disabled, columns = 1, hint, error }: ChoicesProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset className={columns === 2 ? "choices choices-two" : "choices"} disabled={disabled} aria-describedby={described}>
      <legend>{legend}</legend>
      {choices.map((choice) => (
        <label key={choice.value} className="choice">
          <input type="radio" name={name} value={choice.value} defaultChecked={choice.value === defaultValue} required={required} />
          <span className="choice-text">
            <span className="choice-label">{choice.label}</span>
            {choice.hint && <span className="choice-hint">{choice.hint}</span>}
          </span>
        </label>
      ))}
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </fieldset>
  );
}

// A success the user stays on the page for. Read out politely, unlike errors.
export function Done({ state }: { state: FormState }) {
  if (!state.done || state.error) return null;
  return <div role="status" className="done">{state.done}</div>;
}

export function Notice({ state }: { state: FormState }) {
  if (!state.error) return null;
  return (
    <div role="alert" className="notice">
      {state.error}
      {state.loginHint && <> <Link href="/login">로그인하러 가기</Link></>}
    </div>
  );
}

export function Submit({ pending, idle, busy }: { pending: boolean; idle: string; busy: string }) {
  return (
    <button type="submit" className="button" disabled={pending} aria-disabled={pending}>
      {pending ? busy : idle}
    </button>
  );
}
