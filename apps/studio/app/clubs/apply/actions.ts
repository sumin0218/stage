"use server";

import { redirect } from "next/navigation";
import {
  callApi,
  type ApiResult,
  type ClubGenre,
  type EmailVerificationStarted,
  type MyClubApplication,
  type VerificationToken,
} from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { schoolCheck } from "../../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

// UC-30 for the applicant: the school email and its code, then the application itself, and fixing a
// rejected one. The school verification token stays in httpOnly cookies on this server and goes to the
// API in the body of the application, which uses it once (R5). Each success sets the cookies and
// redirects back, so the page shows the step they are at.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const applyPath = "/clubs/apply";
// Where a filed application lands: S095, then S113 from its button.
const sentPath = `${applyPath}?sent=1`;
const slugRule = "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.";
// R61: the chosen campus and the verified email, as both forms answer them.
function campusFailure(code: string, values: Record<string, string>): FormState | undefined {
  if (code === "SCHOOL_EMAIL_MISMATCH") {
    return { error: "학교 메일이 고른 캠퍼스와 맞지 않습니다. 다른 캠퍼스를 골라 주세요.", fields: { campusId: "학교 메일에 맞는 캠퍼스를 골라 주세요." }, values };
  }
  if (code === "REFERENCE_NOT_FOUND") {
    return { error: "목록에 없는 캠퍼스입니다. 다시 골라 주세요.", fields: { campusId: "캠퍼스를 골라 주세요." }, values };
  }
  return undefined;
}

const linkRules = {
  homepageUrl: "https://로 시작하는 홈페이지 주소를 적어 주세요.",
  instagramUrl: "https://instagram.com/계정 형식으로 인스타그램 주소를 적어 주세요.",
  presidentPostLink: "https://로 시작하는 게시물 주소를 적어 주세요.",
};

async function sendCode(email: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<EmailVerificationStarted>("POST", "/studio/school-verifications", {
    token,
    body: { email },
  });
  if (!result.ok) {
    leaveIfSignedOut(result);
    const values = { email };
    if (result.problem.code === "NOT_SCHOOL_EMAIL") {
      return {
        error: "학교 목록에서 이 메일의 학교를 찾지 못했습니다.",
        fields: { email: "학교에서 받은 메일 주소인지 확인해 주세요." },
        values,
      };
    }
    return { ...(commonFailure(result, { email: "이메일 형식을 확인해 주세요." }) ?? unexpected()), values };
  }
  await schoolCheck.start({ email: email.trim().toLowerCase(), verificationId: result.data.verificationId });
  redirect(applyPath);
}

export async function requestSchoolCode(_previous: FormState, form: FormData): Promise<FormState> {
  return sendCode(text(form, "email"));
}

export async function resendSchoolCode(): Promise<FormState> {
  const check = await schoolCheck.read();
  if (!check) redirect(applyPath);
  return sendCode(check.email);
}

export async function confirmSchoolCode(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const check = await schoolCheck.read();
  if (!check) redirect(applyPath);
  const result = await callApi<VerificationToken>(
    "POST",
    `/studio/school-verifications/${encodeURIComponent(check.verificationId)}/confirm`,
    { token, body: { verificationCode: text(form, "verificationCode").trim() } },
  );
  if (result.ok) {
    await schoolCheck.keepToken(check, result.data.verificationToken, result.data.expiresAt);
    redirect(applyPath);
  }
  return codeFailure(result);
}

async function codeFailure(result: Failure): Promise<FormState> {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "VERIFICATION_CODE_MISMATCH": {
      const remaining = result.problem.remainingAttempts ?? 0;
      return remaining > 0
        ? { error: `인증 코드가 맞지 않습니다. ${remaining}번 더 입력할 수 있습니다.` }
        : { error: "입력 횟수를 모두 사용했습니다. 새 코드를 받아 주세요.", resendHint: true };
    }
    case "VERIFICATION_EXPIRED":
      return { error: "이 코드는 더 사용할 수 없습니다. 새 코드를 받아 주세요.", resendHint: true };
    case "NOT_FOUND":
      await schoolCheck.end();
      redirect(applyPath);
  }
  return commonFailure(result, { verificationCode: "메일로 받은 여섯 자리 숫자를 입력해 주세요." }) ?? unexpected();
}

export async function submitApplication(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const check = await schoolCheck.read();
  if (!check?.verificationToken) redirect(applyPath);
  const values = {
    name: text(form, "name"),
    genre: text(form, "genre"),
    slug: text(form, "slug"),
    description: text(form, "description"),
    campusId: text(form, "campusId"),
    homepageUrl: text(form, "homepageUrl"),
    instagramUrl: text(form, "instagramUrl"),
    note: text(form, "note"),
  };
  const result = await callApi<MyClubApplication>("POST", "/studio/club-applications", {
    token,
    body: {
      ...values,
      // The select offers only the eight; the API refuses anything else (VALIDATION_FAILED below).
      genre: values.genre as ClubGenre,
      // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
      slug: values.slug.trim().toLowerCase(),
      schoolVerificationToken: check.verificationToken,
    },
  });
  if (result.ok) {
    await schoolCheck.end();
    redirect(sentPath);
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    // Another tab filed one meanwhile: the page shows it.
    case "APPLICATION_PENDING":
      await schoolCheck.end();
      redirect(applyPath);
    case "VERIFICATION_EXPIRED":
      await schoolCheck.end();
      redirect(`${applyPath}?expired=1`);
    case "ALREADY_EXISTS":
      return {
        error: "이미 사용 중인 동아리 주소입니다.",
        fields: { slug: "다른 주소를 정해 주세요." },
        values,
      };
  }
  const campus = campusFailure(result.problem.code, values);
  if (campus) return campus;
  const state =
    commonFailure(result, {
      name: "동아리 이름을 50자까지 적어 주세요.",
      genre: "장르를 골라 주세요.",
      slug: slugRule,
      description: "소개는 1000자까지 적을 수 있습니다.",
      campusId: "캠퍼스를 골라 주세요.",
      homepageUrl: linkRules.homepageUrl,
      instagramUrl: linkRules.instagramUrl,
      note: "직책과 임기를 1000자까지 적어 주세요.",
    }) ?? unexpected();
  return { ...state, values };
}

// S096: files the rejected application again with the links fixed (R54). The other values, and the
// school email verified for it, carry over, so no new code is needed (정할 것 10). An empty post link
// clears it.
export async function reapplyApplication(applicationId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = {
    homepageUrl: text(form, "homepageUrl").trim(),
    instagramUrl: text(form, "instagramUrl").trim(),
    presidentPostLink: text(form, "presidentPostLink").trim(),
    // Only an application filed before the school list sends one (D56).
    campusId: text(form, "campusId"),
  };
  const result = await callApi<MyClubApplication>(
    "POST",
    `/studio/club-applications/${encodeURIComponent(applicationId)}/reapply`,
    { token, body: { ...values, presidentPostLink: values.presidentPostLink || null, campusId: values.campusId || undefined } },
  );
  if (result.ok) redirect(sentPath);
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    // Filed again from another tab, decided otherwise, or gone: the page shows where it stands now.
    case "APPLICATION_PENDING":
    case "APPLICATION_NOT_REJECTED":
    case "NOT_FOUND":
      redirect(applyPath);
    case "ALREADY_EXISTS":
      return {
        error: "이 신청의 동아리 주소를 다른 동아리가 사용하고 있습니다. 다른 주소로 새로 신청해 주세요.",
        values,
      };
  }
  const campus = campusFailure(result.problem.code, values);
  if (campus) return campus;
  return { ...(commonFailure(result, { ...linkRules, campusId: "캠퍼스를 골라 주세요." }) ?? unexpected()), values };
}

// Starts over with another school email. It stays on the steps even after a decided application.
export async function restartSchoolCheck() {
  await schoolCheck.end();
  redirect(`${applyPath}?new=1`);
}
