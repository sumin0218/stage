"use server";

import { revalidatePath } from "next/cache";
import { callApi, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { fromLocalInput, toLocalInput } from "../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

const fieldNames = {
  name: "공연 이름을 100자까지 적어 주세요.",
  startsAt: "일시를 확인해 주세요.",
  venueName: "공연장을 100자까지 적어 주세요.",
  ticketingMode: "예매 방식을 골라 주세요.",
};

// UC-04: the lead changes the show's basic info. The API checks the role and the show state on
// every request, so a form drawn before the show was published or the role was taken back is
// refused and the page is drawn again.
export async function updateShow(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values: Record<string, string> = {
    name: text(form, "name"),
    startsAt: text(form, "startsAt"),
    venueName: text(form, "venueName"),
  };
  // A published show's form has its mode disabled, so the mode is not sent at all and the form
  // keeps showing the show's own mode.
  if (form.has("ticketingMode")) values.ticketingMode = text(form, "ticketingMode");
  // The date field holds minutes only. Sent back unchanged it would cut the seconds of a time set
  // through the API, so the date goes only when the field differs from the saved time.
  const saved = text(form, "startsAtSaved") || null;
  const body = {
    name: values.name,
    venueName: values.venueName.trim() || null,
    ...(values.startsAt === toLocalInput(saved) ? {} : { startsAt: fromLocalInput(values.startsAt) }),
    ...(values.ticketingMode === undefined ? {} : { ticketingMode: values.ticketingMode }),
  };
  const pagePath = `/shows/${encodeURIComponent(showId)}`;
  const result = await callApi<StudioShow>("PATCH", `/studio/shows/${encodeURIComponent(showId)}`, { token, body });
  if (result.ok) {
    revalidatePath(pagePath);
    revalidatePath("/");
    return { done: "공연 정보를 저장했어요.", values };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "TICKETING_MODE_LOCKED":
      revalidatePath(pagePath);
      return { error: "게시한 뒤에는 예매 방식을 바꿀 수 없어요. 그 사이 공연이 게시되었을 수 있어요.", values };
    case "PUBLISH_REQUIREMENTS_MISSING": {
      const missing = result.problem.missingFields ?? [];
      return {
        error: "게시한 공연은 일시와 공연장을 비울 수 없어요.",
        fields: {
          ...(missing.includes("startsAt") ? { startsAt: "일시를 정해 주세요." } : {}),
          ...(missing.includes("venueName") ? { venueName: "공연장을 적어 주세요." } : {}),
        },
        values,
      };
    }
    case "INVALID_SHOW_STATUS":
      revalidatePath(pagePath);
      return { error: "종료된 공연은 고칠 수 없어요.", values };
    case "FORBIDDEN":
      revalidatePath(pagePath);
      return { error: "공연 대표와 임원진만 고칠 수 있어요. 그 사이 역할이 바뀌었을 수 있어요.", values };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없어요.", values };
    default:
      return { ...(commonFailure(result, fieldNames) ?? unexpected()), values };
  }
}
