"use server";

import { accentTones } from "@stage/ui";
import { revalidatePath } from "next/cache";
import { callApi, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { fromLocalInput, toLocalInput } from "../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

const fieldNames = {
  name: "공연 이름을 100자까지 적어 주세요.",
  startsAt: "시작 예정 시각을 확인해 주세요.",
  endsAt: "종료 예정 시각은 시작 예정 시각보다 늦어야 합니다.",
  venueName: "공연장을 100자까지 적어 주세요.",
  ticketingMode: "예매 방식을 골라 주세요.",
};

// UC-04: the lead changes the show's basic info. The API checks the role and the show state on
// every request, so a form drawn before the show was published or the role was taken back is
// refused and the page is drawn again.
type UpdateShowState = FormState & { confirmEnd?: boolean };

export async function updateShow(
  showId: string,
  saved: { startsAt: string | null; endsAt: string | null },
  previous: UpdateShowState,
  form: FormData,
): Promise<UpdateShowState> {
  const token = await requireToken();
  const values: Record<string, string> = {
    name: text(form, "name"),
    startsAt: text(form, "startsAt"),
    endsAt: text(form, "endsAt"),
    venueName: text(form, "venueName"),
  };
  // A published show's form has its mode disabled, so the mode is not sent at all and the form
  // keeps showing the show's own mode.
  if (form.has("ticketingMode")) values.ticketingMode = text(form, "ticketingMode");
  // The date field holds minutes only. Sent back unchanged it would cut the seconds of a time set
  // through the API, so the date goes only when the field differs from the saved time.
  const startsAt = values.startsAt === toLocalInput(saved.startsAt) ? saved.startsAt : fromLocalInput(values.startsAt);
  const endsAt = values.endsAt === toLocalInput(saved.endsAt) ? saved.endsAt : fromLocalInput(values.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { fields: { endsAt: fieldNames.endsAt }, values };
  }

  const confirmed = previous.confirmEnd && form.get("confirmEnd") === "yes" &&
    Object.entries(values).every(([key, value]) => previous.values?.[key] === value);
  if (endsAt && endsAt !== saved.endsAt && Date.parse(endsAt) <= Date.now() && !confirmed) {
    const current = await callApi<StudioShow>("GET", `/studio/shows/${encodeURIComponent(showId)}`, { token });
    leaveIfSignedOut(current);
    if (current.ok && current.data.status === "PUBLISHED" && current.data.phase !== "ENDED") {
      return { values, confirmEnd: true };
    }
    if (!current.ok) return { ...unexpected(), values };
  }
  const body = {
    name: values.name,
    venueName: values.venueName.trim() || null,
    ...(startsAt === saved.startsAt ? {} : { startsAt }),
    ...(endsAt === saved.endsAt ? {} : { endsAt }),
    ...(values.ticketingMode === undefined ? {} : { ticketingMode: values.ticketingMode }),
  };
  const pagePath = `/shows/${encodeURIComponent(showId)}`;
  const result = await callApi<StudioShow>("PATCH", `/studio/shows/${encodeURIComponent(showId)}`, { token, body });
  if (result.ok) {
    revalidatePath(pagePath);
    revalidatePath("/");
    return { done: "공연 정보를 저장했어요.", values: { ...values, startsAt: toLocalInput(result.data.startsAt), endsAt: toLocalInput(result.data.endsAt) } };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "TICKETING_MODE_LOCKED":
      revalidatePath(pagePath);
      return { error: "공개한 뒤에는 예매 방식을 바꿀 수 없어요. 그 사이 공연이 공개되었을 수 있어요.", values };
    case "PUBLISH_REQUIREMENTS_MISSING": {
      const missing = result.problem.missingFields ?? [];
      return {
        error: "공개한 공연은 일시와 공연장을 비울 수 없어요.",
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

const pageFieldNames = {
  theme: "테마를 골라 주세요.",
  accentColor: "포인트 컬러를 골라 주세요.",
  description: "공연 소개를 5,000자까지 적어 주세요.",
  venueGuide: "공연장 안내를 2,000자까지 적어 주세요.",
  notice: "유의사항을 2,000자까지 적어 주세요.",
};

// UC-07 step 1: the lead or an officer sets the show page. The accent is one of the card colors or
// none, and the theme is UNDERGROUND, the one there is; anything else from the browser is not sent.
// An empty text clears it. On a published show the change reaches audiences at once.
export async function updateShowPage(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = {
    theme: text(form, "theme"),
    accentColor: text(form, "accentColor"),
    description: text(form, "description"),
    venueGuide: text(form, "venueGuide"),
    notice: text(form, "notice"),
  };
  const accent = values.accentColor ? accentTones.find(({ color }) => color === values.accentColor)?.color : null;
  if (accent === undefined || values.theme !== "UNDERGROUND") {
    return {
      error: "입력한 내용을 확인해 주세요.",
      fields: {
        ...(accent === undefined ? { accentColor: pageFieldNames.accentColor } : {}),
        ...(values.theme === "UNDERGROUND" ? {} : { theme: pageFieldNames.theme }),
      },
      values,
    };
  }
  const body = {
    theme: "UNDERGROUND",
    accentColor: accent,
    description: values.description,
    venueGuide: values.venueGuide,
    notice: values.notice,
  };
  const pagePath = `/shows/${encodeURIComponent(showId)}`;
  const result = await callApi<StudioShow>("PATCH", `/studio/shows/${encodeURIComponent(showId)}`, { token, body });
  if (result.ok) {
    revalidatePath(pagePath);
    revalidatePath("/");
    return { done: "공연 페이지를 저장했어요.", values };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "INVALID_SHOW_STATUS":
      revalidatePath(pagePath);
      return { error: "종료된 공연은 고칠 수 없어요.", values };
    case "FORBIDDEN":
      revalidatePath(pagePath);
      return { error: "공연 대표와 임원진만 고칠 수 있어요. 그 사이 역할이 바뀌었을 수 있어요.", values };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없어요.", values };
    default:
      return { ...(commonFailure(result, pageFieldNames) ?? unexpected()), values };
  }
}

// UC-07 step 3: the lead or an officer publishes a draft (R9). The API checks the state and the date
// and venue again, so a page drawn before someone else published or cleared the date is told why.
export async function publishShow(showId: string): Promise<FormState> {
  const token = await requireToken();
  const pagePath = `/shows/${encodeURIComponent(showId)}`;
  const result = await callApi<StudioShow>("POST", `/studio/shows/${encodeURIComponent(showId)}/publish`, { token });
  if (result.ok) {
    revalidatePath(pagePath);
    revalidatePath("/");
    return { done: "공연을 공개했어요." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "PUBLISH_REQUIREMENTS_MISSING": {
      revalidatePath(pagePath);
      const missing = result.problem.missingFields ?? [];
      const date = missing.includes("startsAt");
      const venue = missing.includes("venueName");
      const what = date && !venue ? "일시를" : venue && !date ? "공연장을" : "일시와 공연장을";
      return { error: `공개하려면 ${what} 먼저 정해 주세요.` };
    }
    case "INVALID_SHOW_STATUS":
      revalidatePath(pagePath);
      return { error: "이미 공개했거나 종료된 공연이에요." };
    case "FORBIDDEN":
      revalidatePath(pagePath);
      return { error: "공연 대표와 임원진만 공개할 수 있어요. 그 사이 역할이 바뀌었을 수 있어요." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없어요." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}
