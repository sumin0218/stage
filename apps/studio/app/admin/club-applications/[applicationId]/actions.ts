"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { callApi, type AdminClubApplication, type ApiResult } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";

// UC-30 steps 4–5. The API decides once (R44): a decision another admin made first is refused, and the
// page is drawn again to show it.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const pagePath = (applicationId: string) => `/admin/club-applications/${encodeURIComponent(applicationId)}`;
const apiPath = (applicationId: string) => `/admin/club-applications/${encodeURIComponent(applicationId)}`;

function decisionFailure(applicationId: string, result: Failure): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
    case "NOT_FOUND":
      notFound();
    case "APPLICATION_DECIDED":
      revalidatePath(pagePath(applicationId));
      return { error: "다른 STAGE 관리자가 먼저 결정했어요. 결정된 내용을 확인해 주세요." };
    case "ALREADY_EXISTS":
      return {
        error: "그 사이 같은 주소 이름의 동아리가 생겨 승인할 수 없어요. 이유를 적어 반려하면 신청자가 다른 이름으로 다시 신청해요.",
      };
  }
  return commonFailure(result, { reason: "반려 이유를 500자까지 적어 주세요." }) ?? unexpected();
}

export async function approveApplication(applicationId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<AdminClubApplication>("POST", `${apiPath(applicationId)}/approve`, { token });
  if (!result.ok) return decisionFailure(applicationId, result);
  revalidatePath(pagePath(applicationId));
  return { done: `${result.data.name} 동아리를 등록했어요. 신청자가 대표가 됐고, 결과 메일을 보내요.` };
}

export async function rejectApplication(applicationId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const reason = text(form, "reason");
  const result = await callApi<AdminClubApplication>("POST", `${apiPath(applicationId)}/reject`, {
    token,
    body: { reason },
  });
  if (!result.ok) return { ...decisionFailure(applicationId, result), values: { reason } };
  revalidatePath(pagePath(applicationId));
  return { done: "반려했어요. 신청자에게 이유를 담은 결과 메일을 보내요." };
}
