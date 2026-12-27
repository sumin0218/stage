"use client";

import { useActionState, useState } from "react";
import type { FormState } from "../../../../lib/messages";
import { Done, Notice, Submit, TextArea } from "../../../form-parts";
import { approveApplication, rejectApplication } from "./actions";

const empty: FormState = {};

// Approving makes the club at once and cannot be taken back, so both decisions ask once more.
export function Decision({ applicationId, clubName }: { applicationId: string; clubName: string }) {
  const [approveState, approveAction, approving] = useActionState(approveApplication.bind(null, applicationId), empty);
  const [rejectState, rejectAction, rejecting] = useActionState(rejectApplication.bind(null, applicationId), empty);
  const [confirming, setConfirming] = useState<"approve" | "reject" | undefined>(undefined);
  const pending = approving || rejecting;

  return (
    <>
      <Notice state={approveState} />
      <Done state={approveState} />
      <Done state={rejectState} />
      {confirming === "approve" ? (
        <div className="confirm">
          <p className="form-note">
            {clubName} 동아리를 등록할까요? 신청한 계정이 대표가 되고, 승인은 되돌릴 수 없어요.
          </p>
          <div className="member-actions">
            <form action={approveAction}>
              <button type="submit" className="button" disabled={pending} autoFocus>
                {approving ? "승인하는 중" : "승인하기"}
              </button>
            </form>
            <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
              취소
            </button>
          </div>
        </div>
      ) : confirming === "reject" ? (
        <form action={rejectAction} className="stage-form confirm">
          <Notice state={rejectState} />
          <TextArea
            label="반려 이유" name="reason" required maxLength={500} rows={3}
            hint="결과 메일과 신청자의 스튜디오에 그대로 보여요. 무엇을 확인하지 못했는지 적어 주세요."
            defaultValue={rejectState.values?.reason} error={rejectState.fields?.reason}
          />
          <div className="member-actions">
            <Submit pending={rejecting} idle="반려하기" busy="반려하는 중" />
            <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
              취소
            </button>
          </div>
        </form>
      ) : (
        <div className="member-actions">
          <button type="button" className="button" onClick={() => setConfirming("approve")} disabled={pending}>
            승인
          </button>
          <button type="button" className="button button-quiet" onClick={() => setConfirming("reject")} disabled={pending}>
            반려
          </button>
        </div>
      )}
    </>
  );
}
