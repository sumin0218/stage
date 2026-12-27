"use client";

import Link from "next/link";
import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { FormState } from "../lib/messages";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string; error?: string };

export function Field({ label, hint, error, ...input }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={described} {...input} />
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; hint?: string; error?: string };

export function TextArea({ label, hint, error, ...textarea }: TextAreaProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} aria-invalid={error ? true : undefined} aria-describedby={described} {...textarea} />
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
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
