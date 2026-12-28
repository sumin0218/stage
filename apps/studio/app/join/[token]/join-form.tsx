"use client";

import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Notice, Submit } from "../../form-parts";
import { joinClub } from "./actions";

export function JoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(joinClub.bind(null, token), {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Submit pending={pending} idle="가입하기" busy="가입하는 중" />
    </form>
  );
}
