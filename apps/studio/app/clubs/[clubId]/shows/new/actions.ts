"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { callApi, type StudioShow } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { fromLocalInput } from "../../../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../../../lib/messages";

const fieldNames = {
  name: "공연 이름을 100자까지 적어 주세요.",
  slug: "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.",
  startsAt: "시작 예정 시각을 확인해 주세요.",
  endsAt: "종료 예정 시각은 시작 예정 시각보다 늦어야 합니다.",
  venueName: "공연장을 100자까지 적어 주세요.",
  ticketingMode: "예매 방식을 골라 주세요.",
  leadAccountId: "공연 대표를 골라 주세요.",
};

// UC-04: the president makes a draft show and names its lead, a member of the club (step 3).
export async function createShow(clubId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = {
    name: text(form, "name"),
    slug: text(form, "slug"),
    startsAt: text(form, "startsAt"),
    endsAt: text(form, "endsAt"),
    venueName: text(form, "venueName"),
    ticketingMode: text(form, "ticketingMode"),
    leadAccountId: text(form, "leadAccountId"),
  };
  // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
  const body = {
    slug: values.slug.trim().toLowerCase(),
    name: values.name,
    ticketingMode: values.ticketingMode,
    startsAt: fromLocalInput(values.startsAt) ?? undefined,
    endsAt: fromLocalInput(values.endsAt) ?? undefined,
    venueName: values.venueName.trim() || undefined,
    leadAccountId: values.leadAccountId || undefined,
  };
  const result = await callApi<StudioShow>("POST", `/studio/clubs/${encodeURIComponent(clubId)}/shows`, { token, body });
  if (result.ok) redirect(`/shows/${encodeURIComponent(result.data.showId)}`);
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "ALREADY_EXISTS":
      return {
        error: "이 동아리에 같은 주소의 공연이 있어요.",
        fields: { slug: "다른 주소를 정해 주세요." },
        values,
      };
    case "FORBIDDEN":
      return { error: "동아리 대표만 공연을 만들 수 있어요. 그 사이 대표를 넘겼을 수 있어요.", values };
    case "NOT_FOUND":
      return { error: "동아리를 찾을 수 없어요.", values };
    case "NOT_CLUB_MEMBER":
      // The member list on the page is drawn again without that account.
      revalidatePath(`/clubs/${encodeURIComponent(clubId)}/shows/new`);
      return {
        error: "고른 공연 대표가 이 동아리 구성원이 아니에요. 그 사이 방출되었을 수 있어요.",
        fields: { leadAccountId: "다른 구성원을 골라 주세요." },
        values: { ...values, leadAccountId: "" },
      };
    default:
      return { ...(commonFailure(result, fieldNames) ?? unexpected()), values };
  }
}
