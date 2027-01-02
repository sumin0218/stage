"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { callApi, type AdminClubApplication, type ApiResult } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";

// UC-30 steps 4–5. The API decides once (R44): a decision another admin made first is refused, and the
// review is drawn again to show it. A decision made here goes back to the review, which then shows it.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const pagePath = (applicationId: string) => `/admin/club-applications/${encodeURIComponent(applicationId)}`;

function decisionFailure(applicationId: string, result: Failure): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
    case "NOT_FOUND":
      notFound();
    case "APPLICATION_DECIDED":
      revalidatePath(pagePath(applicationId));
      return { error: "다른 STAGE 관리자가 먼저 결정했습니다. 신청을 다시 열어 결정된 내용을 확인해 주세요." };
    case "ALREADY_EXISTS":
      return {
        error: "그 사이 같은 주소의 동아리가 생겨 승인할 수 없습니다. 반려하면 신청자가 다른 주소로 다시 신청합니다.",
      };
  }
  return commonFailure(result, { reason: "신청자에게 보낼 내용을 500자까지 적어 주세요." }) ?? unexpected();
}

function decided(applicationId: string, result: "approved" | "rejected"): never {
  revalidatePath("/admin", "layout");
  redirect(`${pagePath(applicationId)}?result=${result}`);
}

// S180 승인 확정: the club is made with the applicant as its president, at once.
export async function approveApplication(applicationId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<AdminClubApplication>("POST", `${pagePath(applicationId)}/approve`, { token });
  if (!result.ok) return decisionFailure(applicationId, result);
  decided(applicationId, "approved");
}

// S181 반려 확정: the reason goes to the applicant in the result mail and on their application (S096).
export async function rejectApplication(applicationId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const reason = text(form, "reason");
  const result = await callApi<AdminClubApplication>("POST", `${pagePath(applicationId)}/reject`, {
    token,
    body: { reason },
  });
  if (!result.ok) return { ...decisionFailure(applicationId, result), values: { reason } };
  decided(applicationId, "rejected");
}
