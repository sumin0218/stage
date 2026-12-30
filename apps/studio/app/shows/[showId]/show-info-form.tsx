"use client";

import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Done, Notice, Submit } from "../../form-parts";
import { ShowFields, type ShowFieldValues } from "../show-fields";
import { updateShow } from "./actions";

// savedStartsAt is the show's time as the API gave it, to tell whether the date field was changed.
export function ShowInfoForm({
  showId,
  initial,
  savedStartsAt,
  savedEndsAt,
  published,
}: {
  showId: string;
  initial: ShowFieldValues;
  savedStartsAt: string | null;
  savedEndsAt: string | null;
  published: boolean;
}) {
  const [state, action, pending] = useActionState(updateShow.bind(null, showId, { startsAt: savedStartsAt, endsAt: savedEndsAt }), {} as FormState & { confirmEnd?: boolean });
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <ShowFields state={state} initial={initial} published={published} />
      {state.confirmEnd ? (
        <div className="show-schedule-confirm" role="status">
          <p>저장하면 공연이 바로 종료돼요.</p>
          <button type="submit" className="button" name="confirmEnd" value="yes" disabled={pending}>공연 종료하고 저장</button>
        </div>
      ) : <Submit pending={pending} idle="저장" busy="저장하는 중" />}
    </form>
  );
}
