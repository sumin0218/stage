"use client";

import { useActionState } from "react";
import type { FormState } from "../../../../../lib/messages";
import { Notice, Submit } from "../../../../ui/form";
import { disableJoinLink } from "../../actions";

// S100: turning the link off goes back to the club, which says it is off.
export function DisableForm({ clubId }: { clubId: string }) {
  const [state, action, pending] = useActionState(disableJoinLink.bind(null, clubId), {} as FormState);
  return (
    <form action={action}>
      <Notice state={state} />
      <Submit pending={pending} idle="링크 끄기" busy="끄는 중" />
    </form>
  );
}
