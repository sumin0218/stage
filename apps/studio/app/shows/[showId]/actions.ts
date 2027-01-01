"use server";

import { revalidatePath } from "next/cache";
import { callApi, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { fromLocalInput, toLocalInput } from "../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";
import { missingItems } from "./readiness";

const showPath = (showId: string) => `/studio/shows/${encodeURIComponent(showId)}`;

// Every page of the show frame shows the band, so a change draws them all again, and the show cards.
function redraw(showId: string) {
  revalidatePath(`/shows/${encodeURIComponent(showId)}`, "layout");
  revalidatePath("/");
}

const fieldNames = {
  name: "공연 이름을 100자까지 적어 주세요.",
  startsAt: "공연 시작 시각을 확인해 주세요.",
  endsAt: "공연 종료는 공연 시작보다 늦어야 합니다.",
  venueName: "공연장 이름을 100자까지 적어 주세요.",
  venueLocation: "위치를 100자까지 적어 주세요.",
  description: "공연 소개를 5,000자까지 적어 주세요.",
  venueGuide: "공연장 안내를 2,000자까지 적어 주세요.",
  notice: "유의사항을 2,000자까지 적어 주세요.",
};

export type PageFormState = FormState & { confirmEnd?: boolean };

// What a published show may not clear (R58), by field.
const keptFields: Record<string, string> = {
  startsAt: "공연 시작을 정해 주세요.",
  endsAt: "공연 종료를 정해 주세요.",
  venueName: "공연장 이름을 적어 주세요.",
  description: "공연 소개를 적어 주세요.",
  venueGuide: "공연장 안내를 적어 주세요.",
  notice: "유의사항을 적어 주세요.",
};

// UC-04 and UC-07 step 1: the lead or an officer saves the show page (S125). It reaches audiences at
// once on a published show. The date field holds minutes only, so a time is sent only when the field
// differs from the saved one, which keeps the seconds of a time set through the API. Moving the end of
// a published show into the past ends it, so that asks once more before it is sent.
export async function saveShowPage(
  showId: string,
  saved: { startsAt: string | null; endsAt: string | null },
  previous: PageFormState,
  form: FormData,
): Promise<PageFormState> {
  const token = await requireToken();
  const values: Record<string, string> = {
    name: text(form, "name"),
    startsAt: text(form, "startsAt"),
    endsAt: text(form, "endsAt"),
    venueName: text(form, "venueName"),
    venueLocation: text(form, "venueLocation"),
    description: text(form, "description"),
    venueGuide: text(form, "venueGuide"),
    notice: text(form, "notice"),
  };
  const startsAt = values.startsAt === toLocalInput(saved.startsAt) ? saved.startsAt : fromLocalInput(values.startsAt);
  const endsAt = values.endsAt === toLocalInput(saved.endsAt) ? saved.endsAt : fromLocalInput(values.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { error: "입력한 내용을 확인해 주세요.", fields: { endsAt: fieldNames.endsAt }, values };
  }

  const confirmed = previous.confirmEnd && form.get("confirmEnd") === "yes" &&
    Object.entries(values).every(([key, value]) => previous.values?.[key] === value);
  if (endsAt && endsAt !== saved.endsAt && Date.parse(endsAt) <= Date.now() && !confirmed) {
    const current = await callApi<StudioShow>("GET", showPath(showId), { token });
    leaveIfSignedOut(current);
    if (current.ok && current.data.status === "PUBLISHED" && current.data.phase !== "ENDED") {
      return { values, confirmEnd: true };
    }
    if (!current.ok) return { ...unexpected(), values };
  }

  const body = {
    name: values.name,
    venueName: values.venueName.trim() || null,
    venueLocation: values.venueLocation.trim() || null,
    description: values.description,
    venueGuide: values.venueGuide,
    notice: values.notice,
    ...(startsAt === saved.startsAt ? {} : { startsAt }),
    ...(endsAt === saved.endsAt ? {} : { endsAt }),
  };
  const result = await callApi<StudioShow>("PATCH", showPath(showId), { token, body });
  if (result.ok) {
    redraw(showId);
    return {
      done: "저장했습니다.",
      values: { ...values, startsAt: toLocalInput(result.data.startsAt), endsAt: toLocalInput(result.data.endsAt) },
    };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "PUBLISH_REQUIREMENTS_MISSING": {
      // R58: a published show keeps what publishing needed.
      const missing = new Set<string>(result.problem.missingFields ?? []);
      const kept = Object.entries(keptFields).filter(([field]) => missing.has(field));
      return { error: "공개한 공연은 공개 조건의 값을 비울 수 없습니다.", fields: Object.fromEntries(kept), values };
    }
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 고칠 수 없습니다.", values };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 고칠 수 있습니다. 그 사이 역할이 바뀌었을 수 있습니다.", values };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다.", values };
    default:
      return { ...(commonFailure(result, fieldNames) ?? unexpected()), values };
  }
}

const maxImageBytes = 10 * 1024 * 1024;

// The poster (S125): the lead or an officer puts a new one; the server makes it smaller and picks the
// poster color (R47). The file goes to the API as it is, after the same size and type checks.
export async function uploadPoster(showId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const file = form.get("poster");
  if (!(file instanceof File) || file.size === 0) return { error: "올릴 사진을 골라 주세요." };
  if (file.size > maxImageBytes) return { error: "포스터는 10MB까지 올릴 수 있습니다." };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
  const result = await callApi<StudioShow>("PUT", `${showPath(showId)}/poster`, { token, image: file });
  if (result.ok) {
    redraw(showId);
    return { done: "포스터를 바꿨습니다." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "IMAGE_TOO_LARGE":
      return { error: "포스터는 10MB까지 올릴 수 있습니다." };
    case "IMAGE_TYPE_UNSUPPORTED":
      return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
    case "IMAGE_INVALID":
      return { error: "사진을 읽을 수 없습니다. 다른 파일을 골라 주세요." };
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 고칠 수 없습니다." };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 포스터를 바꿀 수 있습니다." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

// Takes the poster away (S125). The API answers 200 even when there is none, so a page drawn before
// someone else removed it just draws again without one.
export async function deletePoster(showId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<StudioShow>("DELETE", `${showPath(showId)}/poster`, { token });
  if (result.ok) {
    redraw(showId);
    return { done: "포스터를 지웠습니다." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 고칠 수 없습니다." };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 포스터를 지울 수 있습니다." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

// One show photo (S125, R60): the lead or an officer adds it after the others. The screen sends the
// photos chosen at once one by one, so each request stays under the upload limit, and stops at the first
// refusal. The API counts again under the show lock, so a ninth is refused even if two people add at once.
export async function uploadShowPhoto(showId: string, form: FormData): Promise<FormState & { full?: boolean }> {
  const token = await requireToken();
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "올릴 사진을 골라 주세요." };
  if (file.size > maxImageBytes) return { error: "사진은 한 장에 10MB까지 올릴 수 있습니다." };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
  const result = await callApi<StudioShow>("POST", `${showPath(showId)}/photos`, { token, image: file });
  if (result.ok) {
    redraw(showId);
    return { done: "사진을 더했습니다." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "SHOW_PHOTO_LIMIT_REACHED":
      redraw(showId);
      return { error: "공연 대표 사진은 8장까지 올릴 수 있습니다. 먼저 사진을 지워 주세요.", full: true };
    case "IMAGE_TOO_LARGE":
      return { error: "사진은 한 장에 10MB까지 올릴 수 있습니다." };
    case "IMAGE_TYPE_UNSUPPORTED":
      return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
    case "IMAGE_INVALID":
      return { error: "사진을 읽을 수 없습니다. 다른 파일을 골라 주세요." };
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 고칠 수 없습니다." };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 사진을 더할 수 있습니다." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

// Takes a show photo away (S125). A photo someone else took away already answers 200 as well, and the
// page draws again without it.
export async function deleteShowPhoto(showId: string, photoId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<StudioShow>("DELETE", `${showPath(showId)}/photos/${encodeURIComponent(photoId)}`, { token });
  if (result.ok) {
    redraw(showId);
    return { done: "사진을 지웠습니다." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 고칠 수 없습니다." };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 사진을 지울 수 있습니다." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

// UC-07 step 3: the lead or an officer publishes a draft (R9). The API checks the state and the
// conditions again, so a page drawn before someone else published or cleared a value is told why.
export async function publishShow(showId: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<StudioShow>("POST", `${showPath(showId)}/publish`, { token });
  if (result.ok) {
    redraw(showId);
    return { done: "공연을 공개했습니다." };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "PUBLISH_REQUIREMENTS_MISSING": {
      // Someone cleared a value after this page was drawn: the list is drawn again from the server.
      redraw(showId);
      const items = missingItems(result.problem.missingFields ?? []);
      return { error: items.length ? `빠진 항목이 있어 공개하지 않았습니다: ${items.join(", ")}` : "공개에 필요한 항목을 먼저 입력해 주세요." };
    }
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "이미 공개했거나 종료된 공연입니다." };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "공연 대표와 임원진만 공개할 수 있습니다. 그 사이 역할이 바뀌었을 수 있습니다." };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}
