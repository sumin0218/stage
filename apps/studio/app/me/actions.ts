"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { callApi, type AccountProfile, type ApiResult, type MyArtist } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { endPhoneCheck, readPhoneCheck } from "../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../lib/messages";
import { schoolFrom } from "../../lib/profile-form";

const maxImageBytes = 10 * 1024 * 1024;

// A picture the API will take: JPG, PNG or WebP up to 10MB (api.md, 이미지). The API checks again.
function pictureFrom(form: FormData): File | FormState {
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "올릴 사진을 골라 주세요." };
  if (file.size > maxImageBytes) return { error: "사진은 10MB까지 올릴 수 있습니다." };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
  return file;
}

function pictureFailure(result: Extract<ApiResult<unknown>, { ok: false }>): FormState {
  switch (result.problem.code) {
    case "IMAGE_TOO_LARGE":
      return { error: "사진은 10MB까지 올릴 수 있습니다." };
    case "IMAGE_TYPE_UNSUPPORTED":
      return { error: "JPG, PNG, WebP 사진만 올릴 수 있습니다." };
    case "IMAGE_INVALID":
      return { error: "사진을 읽을 수 없습니다. 다른 파일을 골라 주세요." };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}

function redrawMine() {
  revalidatePath("/me", "layout");
  revalidatePath("/");
}

// S085: the account picture. Choosing a file sends it at once; the server keeps no location or device
// data in it (ADR 0009).
export async function changeMyPhoto(_previous: FormState, input: FormData | "remove"): Promise<FormState> {
  const token = await requireToken();
  if (input === "remove") {
    const result = await callApi<AccountProfile>("DELETE", "/studio/me/photo", { token });
    leaveIfSignedOut(result);
    if (!result.ok) return commonFailure(result, {}) ?? unexpected();
    redrawMine();
    return { done: "사진을 지웠습니다." };
  }
  const picture = pictureFrom(input);
  if (!(picture instanceof File)) return picture;
  const result = await callApi<AccountProfile>("PUT", "/studio/me/photo", { token, image: picture });
  leaveIfSignedOut(result);
  if (!result.ok) return pictureFailure(result);
  redrawMine();
  return { done: "사진을 바꿨습니다." };
}

// S084: the account profile. The phone goes only with a new phone token (D49): a number the account
// already has stays, and a changed number that was not confirmed is not saved.
export async function saveMyProfile(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const name = text(form, "name");
  const birthDate = text(form, "birthDate");
  const values = { name, birthDate };
  const phoneToken = (await readPhoneCheck())?.phoneToken;
  const digits = (value: string) => value.replace(/\D/g, "");
  // A changed number is saved only with a live phone token. The page may still say 인증 완료 after the
  // token's cookie ran out, and the API would then keep the old number, so that asks for the code again.
  if (!phoneToken && digits(text(form, "phone")) !== digits(text(form, "savedPhone"))) {
    if (text(form, "phoneVerified") === "1") {
      await endPhoneCheck();
      return { error: "휴대전화 인증이 만료됐습니다. 번호를 다시 인증해 주세요.", phoneReset: true, values };
    }
    return { error: "입력한 내용을 확인해 주세요.", fields: { phone: "바꾼 휴대전화 번호를 인증해 주세요." }, values };
  }
  const school = schoolFrom(form);
  const result = await callApi<AccountProfile>("PATCH", "/studio/me/profile", {
    token,
    body: {
      name,
      birthDate,
      ...(phoneToken ? { phoneVerificationToken: phoneToken } : {}),
      school: school ?? null,
    },
  });
  leaveIfSignedOut(result);
  if (!result.ok) {
    switch (result.problem.code) {
      case "VERIFICATION_EXPIRED":
        await endPhoneCheck();
        return { error: "휴대전화 인증이 만료됐습니다. 번호를 다시 인증해 주세요.", phoneReset: true, values };
      case "PHONE_ALREADY_REGISTERED":
        await endPhoneCheck();
        return { error: "다른 계정이 쓰는 휴대전화 번호입니다. 다른 번호로 인증해 주세요.", phoneReset: true, values };
      case "REFERENCE_NOT_FOUND":
        return { error: "선택한 학교나 학과를 찾을 수 없습니다. 학교 정보를 다시 선택해 주세요.", values };
    }
    const state =
      commonFailure(result, {
        name: "이름은 1자에서 50자 사이로 입력해 주세요.",
        birthDate: "만 14세 이상이고 오늘까지의 날짜를 입력해 주세요.",
        "school.admissionYear": "학교 정보를 다시 선택해 주세요.",
      }) ?? unexpected();
    return { ...state, values };
  }
  await endPhoneCheck();
  redrawMine();
  redirect("/me?saved=profile");
}

const artistPath = (artistId: string) => `/studio/me/artists/${encodeURIComponent(artistId)}`;

// S087: the bio, the Instagram handle and the two consents of a profile linked to this account (R45).
// A profile whose link an officer took off meanwhile is 404.
export async function saveMyArtist(artistId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const bio = text(form, "bio").trim();
  const instagramHandle = text(form, "instagramHandle").trim();
  const profilePublicConsent = form.has("profilePublicConsent");
  const instagramPublicConsent = form.has("instagramPublicConsent");
  const values = {
    bio,
    instagramHandle,
    profilePublicConsent: profilePublicConsent ? "1" : "",
    instagramPublicConsent: instagramPublicConsent ? "1" : "",
  };
  const result = await callApi<MyArtist>("PATCH", artistPath(artistId), {
    token,
    body: {
      bio: bio || null,
      instagramHandle: instagramHandle || null,
      profilePublicConsent,
      instagramPublicConsent,
    },
  });
  leaveIfSignedOut(result);
  if (!result.ok) {
    if (result.problem.code === "NOT_FOUND") {
      redrawMine();
      return { error: "내 계정에 연결된 프로필이 아닙니다. 동아리 임원진이 연결을 풀었을 수 있습니다." };
    }
    const state =
      commonFailure(result, {
        bio: "소개는 1000자까지 적어 주세요.",
        instagramHandle: "인스타그램 아이디는 영문, 숫자, 마침표, 밑줄로 30자까지 적어 주세요.",
      }) ?? unexpected();
    return { ...state, values };
  }
  redrawMine();
  return { done: "저장했습니다." };
}

// S087: the photo of a profile linked to this account. Only its member changes it (R45).
export async function changeMyArtistPhoto(artistId: string, _previous: FormState, input: FormData | "remove"): Promise<FormState> {
  const token = await requireToken();
  const path = `${artistPath(artistId)}/photo`;
  const result =
    input === "remove"
      ? await callApi<MyArtist>("DELETE", path, { token })
      : await (async () => {
          const picture = pictureFrom(input);
          return picture instanceof File ? callApi<MyArtist>("PUT", path, { token, image: picture }) : picture;
        })();
  if (!("ok" in result)) return result;
  leaveIfSignedOut(result);
  if (!result.ok) {
    if (result.problem.code === "NOT_FOUND") {
      redrawMine();
      return { error: "내 계정에 연결된 프로필이 아닙니다. 동아리 임원진이 연결을 풀었을 수 있습니다." };
    }
    return pictureFailure(result);
  }
  redrawMine();
  return { done: input === "remove" ? "사진을 지웠습니다." : "사진을 바꿨습니다." };
}
