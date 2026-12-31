"use server";

import { revalidatePath } from "next/cache";
import { callApi, type ApiResult, type ParticipantRole, type ShowParticipant } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { showRoles } from "../../../../lib/labels";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";

// UC-05. Officers give and take back the staff and artist roles; the president changes the lead (R38).
// The API checks the role and whether the account is a member of the club on every request, so a
// form shown to someone whose role changed meanwhile is refused and the page is drawn again.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

// Arguments bound to an action come back from the browser, so the role and the account are checked
// here before they go into a path: the role is taken from this list, never from the value sent.
const participantRoles: readonly ParticipantRole[] = ["STAFF", "ARTIST"];
const asRole = (value: unknown) => participantRoles.find((role) => role === value);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asAccountId = (value: string) => (uuid.test(value) ? value : undefined);
const showPath = (showId: string) => `/studio/shows/${encodeURIComponent(showId)}`;
const rolePath = (showId: string, accountId: string, role: ParticipantRole) =>
  `${showPath(showId)}/participants/${encodeURIComponent(accountId)}/roles/${role}`;

// The pages that show the roles: this one, the show, and the show cards at home and in the club.
function redraw(showId: string) {
  revalidatePath(`/shows/${encodeURIComponent(showId)}/participants`);
  revalidatePath(`/shows/${encodeURIComponent(showId)}`);
  revalidatePath("/");
}

function participantFailure(showId: string, result: Failure): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
      redraw(showId);
      return { error: "이 일을 할 권한이 없어요. 그 사이 역할이 바뀌었을 수 있어요." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없어요." };
    case "OFFICER_IS_STAFF":
      redraw(showId);
      return { error: "임원진은 모든 공연의 스태프라 해제할 수 없어요. 그 사이 임원진이 되었을 수 있어요." };
    case "NOT_CLUB_MEMBER":
      redraw(showId);
      return {
        error: "고른 계정이 이 동아리 구성원이 아니에요. 그 사이 방출되었을 수 있어요.",
        fields: { accountId: "다른 구성원을 골라 주세요." },
      };
    default:
      return commonFailure(result, { accountId: "구성원을 골라 주세요." }) ?? unexpected();
  }
}

// Giving a role the member holds already changes nothing, so a second click is harmless.
export async function grantRole(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const accountId = asAccountId(text(form, "accountId"));
  const role = asRole(text(form, "role"));
  if (!accountId || !role) {
    return {
      error: "입력한 내용을 확인해 주세요.",
      fields: { ...(!accountId && { accountId: "구성원을 골라 주세요." }), ...(!role && { role: "역할을 골라 주세요." }) },
    };
  }
  const result = await callApi("PUT", rolePath(showId, accountId, role), { token });
  if (!result.ok) return participantFailure(showId, result);
  redraw(showId);
  return { done: `${showRoles[role]} 역할을 줬어요.` };
}

// Taking back a role the account no longer holds changes nothing either.
export async function removeRole(showId: string, accountId: string, role: ParticipantRole): Promise<FormState> {
  const token = await requireToken();
  const checkedRole = asRole(role);
  const checkedAccountId = asAccountId(accountId);
  if (!checkedRole || !checkedAccountId) return unexpected();
  const result = await callApi("DELETE", rolePath(showId, checkedAccountId, checkedRole), { token });
  if (!result.ok) return participantFailure(showId, result);
  redraw(showId);
  return {};
}

// The old lead loses only the lead role; its staff and artist roles stay.
export async function changeLead(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const accountId = asAccountId(text(form, "accountId"));
  if (!accountId) return { error: "입력한 내용을 확인해 주세요.", fields: { accountId: "새 공연 대표를 골라 주세요." } };
  const result = await callApi<ShowParticipant[]>("PUT", `${showPath(showId)}/lead`, { token, body: { accountId } });
  if (!result.ok) {
    if (result.problem.code === "FORBIDDEN") {
      redraw(showId);
      return { error: "공연 대표는 동아리 대표만 바꿀 수 있어요. 그 사이 대표를 넘겼을 수 있어요." };
    }
    return participantFailure(showId, result);
  }
  redraw(showId);
  const lead = result.data.find((participant) => participant.roles.includes("LEAD"));
  return { done: lead ? `${lead.name}님이 공연 대표가 됐어요.` : "공연 대표를 바꿨어요." };
}
