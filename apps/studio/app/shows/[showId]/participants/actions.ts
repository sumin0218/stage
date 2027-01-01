"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { callApi, type ApiResult, type ShowArtist, type ShowParticipant, type StudioArtist } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";

// S116 (UC-03, UC-05). Officers put artists in the lineup, register artists, and add or take back staff;
// the president changes the lead (R38). The API checks the role, the club and the show state on every
// request, so a form drawn before a role or the show changed is refused and the page is drawn again.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

// Arguments bound to an action come back from the browser, so ids are checked before they go into a path.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asId = (value: string) => (uuid.test(value) ? value : undefined);
const showPath = (showId: string) => `/studio/shows/${encodeURIComponent(showId)}`;

function redraw(showId: string) {
  revalidatePath(`/shows/${encodeURIComponent(showId)}`, "layout");
  revalidatePath("/");
}

// What to fix in each field of the 새로 등록 cards. The API names the same fields (R59).
const guestFields = {
  name: "아티스트 이름을 50자까지 적어 주세요.",
  guestType: "소속을 골라 주세요.",
  schoolName: "다른 대학 아티스트는 학교 이름을 50자까지 적어 주세요.",
};

function failure(showId: string, result: Failure): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
      redraw(showId);
      return { error: "이 일을 할 권한이 없습니다. 그 사이 역할이 바뀌었을 수 있습니다." };
    case "NOT_FOUND":
      redraw(showId);
      return { error: "공연이나 아티스트를 찾을 수 없습니다. 그 사이 지워졌을 수 있습니다." };
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 바꿀 수 없습니다." };
    case "OFFICER_IS_STAFF":
      redraw(showId);
      return { error: "임원진은 모든 공연의 스태프라 해제할 수 없습니다. 그 사이 임원진이 되었을 수 있습니다." };
    case "NOT_CLUB_MEMBER":
      redraw(showId);
      return { error: "고른 계정이 이 동아리 구성원이 아닙니다. 그 사이 방출되었을 수 있습니다.", fields: { accountId: "다른 부원을 골라 주세요." } };
    case "ALREADY_EXISTS":
      redraw(showId);
      return { error: "이 부원은 이미 다른 아티스트 프로필에 연결되어 있습니다.", fields: { accountId: "다른 부원을 골라 주세요." } };
    default:
      return commonFailure(result, { ...guestFields, accountId: "부원을 골라 주세요." }) ?? unexpected();
  }
}

// 넣기 and 빼기. Putting in an artist that is in the lineup already, or taking out one that is not,
// changes nothing, so a second press is harmless.
export async function setLineup(showId: string, artistId: string, inLineup: boolean): Promise<FormState> {
  const token = await requireToken();
  const id = asId(artistId);
  if (!id) return unexpected();
  const result = await callApi<ShowArtist[]>(inLineup ? "PUT" : "DELETE", `${showPath(showId)}/artists/${id}`, { token });
  if (!result.ok) return failure(showId, result);
  redraw(showId);
  return {};
}

type GuestType = NonNullable<StudioArtist["guestType"]>;
// Who the new profile is: a member's account (R41), or where an artist without one comes from (R59).
type ArtistOrigin = { accountId: string } | { guestType: GuestType; schoolName?: string };

// A new artist gets an address made here; the club's artist page changes it later. A taken address is
// tried again with another one, but a member who is linked already is not.
async function createArtist(clubId: string, token: string, name: string, origin: ArtistOrigin) {
  let result: ApiResult<StudioArtist> | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const slug = `artist-${randomBytes(4).toString("hex")}`;
    result = await callApi<StudioArtist>("POST", `/studio/clubs/${encodeURIComponent(clubId)}/artists`, {
      token, body: { name, slug, ...origin },
    });
    if (result.ok || result.problem.code !== "ALREADY_EXISTS" || result.problem.field === "accountId") break;
  }
  return result!;
}

// 새로 등록 (S116): 부원을 아티스트로 links the profile to a member (R41); 외부 아티스트 has no account
// (D12) and comes from another school, named, or from outside (R59). Either goes into this show's lineup
// at once when the box is checked: a second request, so a refused lineup still leaves the artist.
export async function registerArtist(
  showId: string, clubId: string, kind: "member" | "external", _previous: FormState, form: FormData,
): Promise<FormState> {
  const token = await requireToken();
  const club = asId(clubId);
  if (!club) return unexpected();
  const intoLineup = form.has("lineup");
  let name: string;
  let origin: ArtistOrigin;
  let values: Record<string, string> = {};
  if (kind === "member") {
    const accountId = asId(text(form, "accountId"));
    name = text(form, "memberName").trim();
    if (!accountId || !name) return { error: "입력한 내용을 확인해 주세요.", fields: { accountId: "부원을 골라 주세요." } };
    origin = { accountId };
  } else {
    const guestType = text(form, "guestType");
    if (guestType !== "OTHER_SCHOOL" && guestType !== "EXTERNAL") return unexpected();
    name = text(form, "name").trim();
    // 학교 밖 sends no school name: its field is turned off.
    const schoolName = guestType === "OTHER_SCHOOL" ? text(form, "schoolName").trim() : "";
    values = { name, schoolName };
    const fields: Record<string, string> = {};
    if (!name || name.length > 50) fields.name = guestFields.name;
    if (guestType === "OTHER_SCHOOL" && (!schoolName || schoolName.length > 50)) fields.schoolName = guestFields.schoolName;
    if (Object.keys(fields).length > 0) return { error: "입력한 내용을 확인해 주세요.", fields, values };
    origin = guestType === "OTHER_SCHOOL" ? { guestType, schoolName } : { guestType };
  }
  const created = await createArtist(club, token, name, origin);
  if (!created.ok) return { ...failure(showId, created), values: { ...values, name } };
  if (intoLineup) {
    const put = await callApi<ShowArtist[]>("PUT", `${showPath(showId)}/artists/${created.data.artistId}`, { token });
    if (!put.ok) {
      leaveIfSignedOut(put);
      redraw(showId);
      return { error: `${name}을(를) 등록했지만 라인업에 넣지 못했습니다. 아티스트 찾기에서 넣어 주세요.` };
    }
  }
  redraw(showId);
  return { done: intoLineup ? `${name}을(를) 등록하고 라인업에 넣었습니다.` : `${name}을(를) 등록했습니다.` };
}

// 스태프로 추가 and 해제. Officers are staff in every show and are never added or taken back (R55).
export async function removeStaff(showId: string, accountId: string): Promise<FormState> {
  const token = await requireToken();
  const id = asId(accountId);
  if (!id) return unexpected();
  const result = await callApi("DELETE", `${showPath(showId)}/participants/${id}/roles/STAFF`, { token });
  if (!result.ok) return failure(showId, result);
  redraw(showId);
  return {};
}

export async function addStaff(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const id = asId(text(form, "accountId"));
  if (!id) return { error: "입력한 내용을 확인해 주세요.", fields: { accountId: "부원을 골라 주세요." } };
  const result = await callApi("PUT", `${showPath(showId)}/participants/${id}/roles/STAFF`, { token });
  if (!result.ok) return failure(showId, result);
  redraw(showId);
  return { done: "스태프로 추가했습니다." };
}

// The old lead loses only the lead role; its staff and artist roles stay.
export async function changeLead(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const accountId = asId(text(form, "accountId"));
  if (!accountId) return { error: "입력한 내용을 확인해 주세요.", fields: { accountId: "새 대표를 골라 주세요." } };
  const result = await callApi<ShowParticipant[]>("PUT", `${showPath(showId)}/lead`, { token, body: { accountId } });
  if (!result.ok) {
    if (result.problem.code === "FORBIDDEN") {
      leaveIfSignedOut(result);
      redraw(showId);
      return { error: "공연 대표는 동아리 대표만 바꿀 수 있습니다. 그 사이 대표를 넘겼을 수 있습니다." };
    }
    return failure(showId, result);
  }
  redraw(showId);
  const lead = result.data.find((participant) => participant.roles.includes("LEAD"));
  return { done: lead ? `${lead.name}님이 공연 대표가 됐습니다.` : "공연 대표를 바꿨습니다." };
}
