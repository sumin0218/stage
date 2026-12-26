"use client";

import Link from "next/link";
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
        defaultValue={state.values?.email} error={state.fields?.email}
      />
      <Field
        label="비밀번호" name="password" type="password" autoComplete="current-password" required maxLength={128}
        error={state.fields?.password}
      />
      <Submit pending={pending} idle="로그인" busy="로그인하는 중" />
      <p className="form-links">계정이 없나요? <Link href="/signup">계정 만들기</Link></p>
    </form>
  );
}
