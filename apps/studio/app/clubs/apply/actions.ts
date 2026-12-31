"use server";

import { redirect } from "next/navigation";
import {
  callApi,
  type ApiResult,
  type EmailVerificationStarted,
  type MyClubApplication,
  type VerificationToken,
} from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { schoolCheck } from "../../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

// UC-30 for the applicant: the school email and its code, then the application itself. The school
// verification token stays in httpOnly cookies on this server and goes to the API in the body of the
// application, which uses it once (R5). Each success sets the cookies and redirects back, so the page
// shows the step they are at.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const applyPath = "/clubs/apply";
const slugRule = "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.";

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
        error: "학교에서 받은 메일 주소만 쓸 수 있어요.",
        fields: { email: ".ac.kr로 끝나는 학교 메일을 적어 주세요." },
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
        ? { error: `인증 코드가 맞지 않아요. ${remaining}번 더 입력할 수 있어요.` }
        : { error: "입력 횟수를 모두 썼어요. 새 코드를 받아 주세요.", resendHint: true };
    }
    case "VERIFICATION_EXPIRED":
      return { error: "이 코드는 더 쓸 수 없어요. 새 코드를 받아 주세요.", resendHint: true };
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
    slug: text(form, "slug"),
    description: text(form, "description"),
    schoolName: text(form, "schoolName"),
    homepageUrl: text(form, "homepageUrl"),
    instagramUrl: text(form, "instagramUrl"),
    note: text(form, "note"),
  };
  const result = await callApi<MyClubApplication>("POST", "/studio/club-applications", {
    token,
    body: {
      ...values,
      // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
      slug: values.slug.trim().toLowerCase(),
      schoolVerificationToken: check.verificationToken,
    },
  });
  if (result.ok) {
    await schoolCheck.end();
    redirect(applyPath);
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
        error: "이미 쓰이고 있는 동아리 주소예요.",
        fields: { slug: "다른 주소를 정해 주세요." },
        values,
      };
  }
  const state =
    commonFailure(result, {
      name: "동아리 이름을 50자까지 적어 주세요.",
      slug: slugRule,
      description: "소개는 1000자까지예요.",
      schoolName: "학교 이름을 50자까지 적어 주세요.",
      homepageUrl: "https://로 시작하는 홈페이지 주소를 적어 주세요.",
      instagramUrl: "https://instagram.com/계정 형식의 인스타그램 계정 주소를 적어 주세요.",
      note: "직책과 임기를 1000자까지 적어 주세요.",
    }) ?? unexpected();
  return { ...state, values };
}

// Starts over with another school email.
export async function restartSchoolCheck() {
  await schoolCheck.end();
  redirect(applyPath);
}
