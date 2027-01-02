"use client";

import { useActionState } from "react";
import type { FormState } from "../../lib/messages";
import { Field, Notice, Submit } from "../ui/form";
import { openJoinLink } from "./actions";

// S110: the join address, then 초대 확인 opens the invitation (S099).
export function LinkForm() {
  const [state, action, pending] = useActionState(openJoinLink, {} as FormState);
  return (
    <form action={action}>
      <Notice state={state} />
      <Field
        label="가입 링크" name="link" type="text" inputMode="url" autoComplete="off" spellCheck={false} required
        placeholder="https://studio.stage.example/join/…" defaultValue={state.values?.link} error={state.fields?.link}
        key={state.values?.link}
      />
      <Submit pending={pending} idle="초대 확인" busy="확인하는 중" />
    </form>
  );
}
