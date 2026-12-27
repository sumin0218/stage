"use client";

import { useActionState } from "react";
import type { FormState } from "../../lib/messages";
import { Field, Notice, Submit } from "../form-parts";
import { login } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Field
        label="이메일" name="email" type="email" autoComplete="email" required maxLength={254}
        placeholder="name@example.com" defaultValue={state.values?.email} error={state.fields?.email}
      />
      <Field
        label="비밀번호" name="password" type="password" autoComplete="current-password" required maxLength={128}
        placeholder="비밀번호 입력" error={state.fields?.password}
      />
      <Submit pending={pending} idle="로그인" busy="로그인하는 중" />
    </form>
  );
}
