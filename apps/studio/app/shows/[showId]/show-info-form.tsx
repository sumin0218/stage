"use client";

import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Done, Notice, Submit } from "../../form-parts";
import { ShowFields, type ShowFieldValues } from "../show-fields";
import { updateShow } from "./actions";

export function ShowInfoForm({ showId, initial, published }: { showId: string; initial: ShowFieldValues; published: boolean }) {
  const [state, action, pending] = useActionState(updateShow.bind(null, showId), {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <ShowFields state={state} initial={initial} published={published} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}
