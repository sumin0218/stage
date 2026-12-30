"use server";

import { redirect } from "next/navigation";
import { callApi, type ApiResult, type ArtistCreateRequest, type ArtistUpdateRequest, type StudioArtist } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";
import { artistHref, readArtistQuery, type ArtistQuery } from "./location";

type Command = "create" | "update" | "delete" | "upload" | "remove-photo";

function failure(result: Extract<ApiResult<unknown>, { ok: false }>): FormState {
  switch (result.problem.code) {
    case "ALREADY_EXISTS": {
      const field = result.problem.field;
      const message = field === "accountId" ? "이미 다른 아티스트에 연결된 부원이에요." : "이미 사용 중인 주소 이름이에요.";
      return { error: message, fields: { [field ?? "slug"]: message } };
    }
    case "NOT_CLUB_MEMBER": return { error: "이 동아리의 부원을 선택해 주세요." };
    case "ARTIST_LINKED": return { error: "연결된 부원이 소개와 공개 동의를 관리해요." };
    case "ARTIST_IN_USE": return { error: "공연 기록이 남아 있는 아티스트는 삭제할 수 없어요." };
    case "IMAGE_TOO_LARGE": return { error: "사진 용량은 10MB 이하여야 해요." };
    case "IMAGE_TYPE_UNSUPPORTED": return { error: "지원하는 이미지 형식을 선택해 주세요." };
    case "IMAGE_INVALID": return { error: "사진을 읽을 수 없어요. 다른 파일을 선택해 주세요." };
    case "FORBIDDEN": return { error: "동아리 임원진만 아티스트를 관리할 수 있어요." };
    case "NOT_FOUND": return { error: "아티스트를 찾을 수 없어요. 목록을 다시 확인해 주세요." };
    default: return commonFailure(result, {
      name: "아티스트 이름을 확인해 주세요.",
      slug: "영문 소문자, 숫자, 하이픈으로 주소를 입력해 주세요.",
      accountId: "연결할 부원을 확인해 주세요.",
      bio: "소개는 1,000자 이하여야 해요.",
    }) ?? unexpected();
  }
}

export async function changeArtist(
  clubId: string, artistId: string | null, query: ArtistQuery, command: Command, _state: FormState, form: FormData,
): Promise<FormState> {
  const token = await requireToken();
  const base = `/clubs/${encodeURIComponent(clubId)}/artists`;
  const api = `/studio${base}`;
  const record = artistId ? `${api}/${encodeURIComponent(artistId)}` : api;
  const currentQuery = readArtistQuery(query);
  let result: ApiResult<unknown>;

  if (command === "create" || command === "update") {
    const name = text(form, "name").trim();
    const slug = text(form, "slug").trim();
    const accountId = text(form, "accountId");
    const bio = text(form, "bio").trim();
    const photoConsent = form.has("photoPublicConsent");
    const bioConsent = form.has("bioPublicConsent");
    const values = { name, slug, accountId, bio, photoConsent: String(photoConsent), bioConsent: String(bioConsent) };
    // Private guest fields are sent only when the target profile is a guest.
    const visibleFields = accountId ? {} : { bio, photoPublicConsent: photoConsent, bioPublicConsent: bioConsent };
    if (command === "create") {
      const body: Pick<ArtistCreateRequest, "name" | "slug"> & Partial<ArtistCreateRequest> = { name, slug, ...(accountId ? { accountId } : {}), ...visibleFields };
      result = await callApi<StudioArtist>("POST", api, { token, body });
    } else {
      const body: ArtistUpdateRequest = { name, slug, accountId: accountId || null, ...visibleFields };
      result = await callApi<StudioArtist>("PATCH", record, { token, body });
    }
    leaveIfSignedOut(result);
    if (!result.ok) return { ...failure(result), values };
  } else if (command === "upload") {
    const image = form.get("photo");
    if (!(image instanceof File) || !image.size) return { error: "사진을 선택해 주세요." };
    if (image.size > 10 * 1024 * 1024) return { error: "사진 용량은 10MB 이하여야 해요." };
    if (!image.type.startsWith("image/")) return { error: "이미지 파일을 선택해 주세요." };
    result = await callApi<StudioArtist>("PUT", `${record}/photo`, { token, image });
  } else {
    result = await callApi<StudioArtist>("DELETE", command === "remove-photo" ? `${record}/photo` : record, { token });
  }

  leaveIfSignedOut(result);
  if (!result.ok) return failure(result);
  const destination = (command === "upload" || command === "remove-photo") && artistId ? `${base}/${encodeURIComponent(artistId)}` : base;
  redirect(artistHref(destination, currentQuery));
}
