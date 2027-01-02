"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { callApi, type ApiResult, type ClubJoinLinkCreated, type ClubMember } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

// UC-02 steps 2–5. Officers add and expel members; the president names officers and hands over.
// UC-29: officers make and turn off the join link.
// The API checks the role on every request, so a form shown to someone whose role changed meanwhile
// is refused and the page is drawn again.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const clubPath = (clubId: string) => `/clubs/${encodeURIComponent(clubId)}`;
const membersPath = (clubId: string) => `/studio/clubs/${encodeURIComponent(clubId)}/members`;
const memberPath = (clubId: string, accountId: string) => `${membersPath(clubId)}/${encodeURIComponent(accountId)}`;
const joinLinkPath = (clubId: string) => `/studio/clubs/${encodeURIComponent(clubId)}/join-link`;

// Failures the member actions share. Most redraw the page so it shows the roles as they are now.
function memberFailure(clubId: string, result: Failure): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
      revalidatePath(clubPath(clubId));
      return { error: "이 일을 할 권한이 없어요. 그 사이 역할이 바뀌었을 수 있어요." };
    case "NOT_FOUND":
      revalidatePath(clubPath(clubId));
      return { error: "이미 동아리에서 빠진 구성원이에요." };
    case "TARGET_IS_PRESIDENT":
      revalidatePath(clubPath(clubId));
      return { error: "대표는 해제하거나 방출할 수 없어요. 대표는 넘기기로만 바뀌어요." };
    case "TARGET_IS_OFFICER":
      revalidatePath(clubPath(clubId));
      return { error: "임원진은 방출할 수 없어요. 대표가 먼저 부원으로 해제해야 해요." };
    case "TARGET_NOT_OFFICER":
      revalidatePath(clubPath(clubId));
      return { error: "대표는 임원진에게만 넘길 수 있어요. 그 사이 임원진에서 해제되었을 수 있어요." };
    case "TARGET_IS_LEAD": {
      const count = result.problem.showIds?.length ?? 0;
      return {
        error: `이 부원이 공연 대표인 공연이 ${count}개 있어요. 대표가 그 공연들의 공연 대표를 먼저 바꿔야 해요.`,
      };
    }
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

// An added account always starts as a member (부원).
export async function addMember(clubId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const email = text(form, "email");
  const result = await callApi<ClubMember>("POST", membersPath(clubId), { token, body: { email } });
  if (result.ok) {
    revalidatePath(clubPath(clubId));
    return { done: `${result.data.name}님을 부원으로 추가했어요.` };
  }
  const values = { email };
  switch (result.problem.code) {
    case "ACCOUNT_NOT_FOUND":
      return { error: "이 이메일로 만든 STAGE 계정이 없어요. 먼저 계정을 만들어 달라고 요청해 주세요.", values };
    case "ALREADY_EXISTS":
      return { error: "이미 이 동아리의 구성원이에요.", values };
    case "VALIDATION_FAILED":
      return { error: "입력한 내용을 확인해 주세요.", fields: { email: "이메일 형식을 확인해 주세요." }, values };
    default:
      return { ...memberFailure(clubId, result), values };
  }
}

// The president names an officer or takes the role back.
export async function setRole(clubId: string, accountId: string, role: "OFFICER" | "MEMBER"): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<ClubMember>("PATCH", memberPath(clubId, accountId), { token, body: { role } });
  if (!result.ok) return memberFailure(clubId, result);
  revalidatePath(clubPath(clubId));
  return {};
}

// The president hands over to an officer and becomes an officer.
export async function handOver(clubId: string, accountId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<ClubMember>("POST", `${memberPath(clubId, accountId)}/hand-over`, { token });
  if (!result.ok) return memberFailure(clubId, result);
  revalidatePath(clubPath(clubId));
  return {};
}

// The API gives the token of a new link once, in this answer, so the sheet shows the address now.
export interface JoinLinkState extends FormState {
  token?: string;
  joinLinkId?: string;
}

// Making a link turns off the one before it (R40).
export async function createJoinLink(clubId: string): Promise<JoinLinkState> {
  const token = await requireToken();
  const result = await callApi<ClubJoinLinkCreated>("POST", joinLinkPath(clubId), { token });
  if (!result.ok) return joinLinkFailure(clubId, result);
  revalidatePath(clubPath(clubId));
  return { token: result.data.token, joinLinkId: result.data.joinLinkId };
}

// S100. Already off counts as done: another officer turned it off or made a new one meanwhile. Either way
// the club page says the link is off and offers a new one.
export async function disableJoinLink(clubId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi("DELETE", joinLinkPath(clubId), { token });
  if (!result.ok && result.problem.code !== "NOT_FOUND") return joinLinkFailure(clubId, result);
  revalidatePath(clubPath(clubId));
  redirect(`${clubPath(clubId)}?joinLink=off`);
}

function joinLinkFailure(clubId: string, result: Failure): JoinLinkState {
  leaveIfSignedOut(result);
  if (result.problem.code === "FORBIDDEN") {
    revalidatePath(clubPath(clubId));
    return { error: "가입 링크는 임원진만 다룰 수 있습니다. 그 사이 역할이 바뀌었을 수 있습니다." };
  }
  return commonFailure(result, {}) ?? unexpected();
}

// Expelling takes back the member's show roles in this club; the account and its records stay.
export async function expelMember(clubId: string, accountId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi("DELETE", memberPath(clubId, accountId), { token });
  if (!result.ok) return memberFailure(clubId, result);
  revalidatePath(clubPath(clubId));
  return {};
}
