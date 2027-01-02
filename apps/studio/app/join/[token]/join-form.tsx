"use client";

import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Notice, Submit } from "../../ui/form";
import { joinClub } from "./actions";

// S099: joining makes the account a member of the club the link opens.
export function JoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(joinClub.bind(null, token), {} as FormState);
  return (
    <form action={action}>
      <Notice state={state} />
      <Submit pending={pending} idle="부원으로 가입하기" busy="가입하는 중" />
    </form>
  );
}
