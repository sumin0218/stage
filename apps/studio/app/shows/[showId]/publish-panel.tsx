"use client";

import { useActionState, useState } from "react";
import type { FormState } from "../../../lib/messages";
import { Notice } from "../../form-parts";
import { publishShow } from "./actions";

// UC-07 step 3, for the lead and the officers of a draft. Publishing cannot be taken back, so it asks
// once more and says what changes. A draft without a date or a venue is told what to fill first;
// the API checks again either way (R9).
export function PublishPanel({ showId, missing, modeName, free }: {
  showId: string;
  missing: ("startsAt" | "venueName")[];
  modeName: string;
  free: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(publishShow.bind(null, showId), {} as FormState);
  if (missing.length > 0) {
    const what = missing.length === 2 ? "일시와 공연장이" : missing[0] === "startsAt" ? "일시가" : "공연장이";
    return <p className="form-note">공개하려면 {what} 필요해요. 기본 정보에서 먼저 정해 주세요.</p>;
  }
  if (!confirming) {
    return (
      <div className="stage-form">
        <Notice state={state} />
        <button type="button" className="button" onClick={() => setConfirming(true)}>공개하기</button>
      </div>
    );
  }
  return (
    <form action={action} className="stage-form confirm">
      <Notice state={state} />
      <p className="form-note">
        공개할까요? 공개하면 관객이 공연 페이지와 출연자 페이지를 볼 수 있어요. 예매 방식({modeName})은 바꿀 수 없고, 일시와 공연장은 비울 수 없어요.
        {free && " 예매는 티켓 배정을 마치고 예매 오픈 시각이 되어야 열려요."}
      </p>
      <div className="member-actions">
        <button type="submit" className="button" disabled={pending} autoFocus>
          {pending ? "공개하는 중" : "공개 확정"}
        </button>
        <button type="button" className="link-button" onClick={() => setConfirming(false)} disabled={pending}>취소</button>
      </div>
    </form>
  );
}
