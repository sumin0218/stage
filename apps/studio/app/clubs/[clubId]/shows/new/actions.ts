"use server";

import { redirect } from "next/navigation";
import { callApi, type StudioShow } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { fromLocalInput } from "../../../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../../../lib/messages";

const fieldNames = {
  name: "공연 이름을 100자까지 적어 주세요.",
  slug: "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.",
  startsAt: "일시를 확인해 주세요.",
  venueName: "공연장을 100자까지 적어 주세요.",
  ticketingMode: "예매 방식을 골라 주세요.",
};

// UC-04: any member of the club makes a draft show and becomes its lead.
export async function createShow(clubId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = {
    name: text(form, "name"),
    slug: text(form, "slug"),
    startsAt: text(form, "startsAt"),
    venueName: text(form, "venueName"),
    ticketingMode: text(form, "ticketingMode"),
  };
  // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
  const body = {
    slug: values.slug.trim().toLowerCase(),
    name: values.name,
    ticketingMode: values.ticketingMode,
    startsAt: fromLocalInput(values.startsAt) ?? undefined,
    venueName: values.venueName.trim() || undefined,
  };
  const result = await callApi<StudioShow>("POST", `/studio/clubs/${encodeURIComponent(clubId)}/shows`, { token, body });
  if (result.ok) redirect(`/shows/${encodeURIComponent(result.data.showId)}`);
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "ALREADY_EXISTS":
      return {
        error: "이 동아리에 같은 주소 이름의 공연이 있어요.",
        fields: { slug: "다른 주소 이름을 정해 주세요." },
        values,
      };
    case "FORBIDDEN":
      return { error: "이 동아리의 구성원만 공연을 만들 수 있어요. 그 사이 동아리에서 제외되었을 수 있어요.", values };
    case "NOT_FOUND":
      return { error: "동아리를 찾을 수 없어요.", values };
    default:
      return { ...(commonFailure(result, fieldNames) ?? unexpected()), values };
  }
}
