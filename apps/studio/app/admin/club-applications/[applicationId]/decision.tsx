"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "../../../../lib/messages";
import { Labeled, Notice, Submit } from "../../../ui/form";
import { approveApplication, rejectApplication } from "./actions";

const empty: FormState = {};

// S180: the review itself asks before approving (the note above), so the button approves at once.
export function ApproveForm({ applicationId }: { applicationId: string }) {
  const [state, action, pending] = useActionState(approveApplication.bind(null, applicationId), empty);
  return (
    <form action={action}>
      <Submit pending={pending} idle="승인 확정" busy="승인하는 중" />
      <Notice state={state} />
    </form>
  );
}

// S181: what the applicant reads in the result mail and on their application.
export function RejectForm({ applicationId, back }: { applicationId: string; back: string }) {
  const [state, action, pending] = useActionState(rejectApplication.bind(null, applicationId), empty);
  return (
    <form action={action} className="a-section a-section-tight a-cool">
      <Labeled label="신청자에게 보낼 내용" error={state.fields?.reason}>
        {(described) => (
          <textarea
            className="s-input" name="reason" required maxLength={500}
            placeholder="공식 SNS에서 회장 이름이 보이는 게시물을 첨부해 주세요."
            defaultValue={state.values?.reason} aria-invalid={state.fields?.reason ? true : undefined}
            aria-describedby={described}
          />
        )}
      </Labeled>
      <Notice state={state} />
      <Submit pending={pending} idle="반려 확정" busy="반려하는 중" />
      <p className="s-link-line">
        <Link href={back} className="s-link">취소</Link>
      </p>
    </form>
  );
}
