"use server";

import { callApi, type ApiResult, type Campus, type Department, type PhoneVerificationStarted, type VerificationToken } from "../lib/api";
import { endPhoneCheck, keepPhoneToken, readPhoneCheck, readSignup, sessionToken, startPhoneCheck } from "../lib/cookies";
import { waitText } from "../lib/messages";
import { formatPhone } from "../lib/profile";

// The phone row and the school picker of S080 and profile setup call these from the browser. The
// studio server talks to the API; the phone token stays in its httpOnly cookie (lib/cookies.ts), so
// nothing here returns a token or a code.

export type PhoneMode = "signup" | "account";

export type SendResult =
  | { ok: true; phone: string; secondsLeft: number; resendIn: number; toast: string }
  | { ok: false; error: string; unavailable?: boolean };

export type ConfirmResult = { ok: true; phone: string; toast: string } | { ok: false; error: string; restart?: boolean };

const mobile = /^01[016789][0-9]{7,8}$/;
const secondsUntil = (iso: string) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
const failed = "지금은 처리할 수 없습니다. 잠시 뒤 다시 시도해 주세요.";

// D49: texts a six-digit code to the number. During sign-up the email token stands in for the session.
export async function sendPhoneCode(mode: PhoneMode, phone: string): Promise<SendResult> {
  const digits = phone.replace(/[\s-]/g, "");
  if (!mobile.test(digits)) return { ok: false, error: "휴대전화 번호를 010-1234-5678처럼 입력해 주세요." };
  let result: ApiResult<PhoneVerificationStarted>;
  if (mode === "signup") {
    const signup = await readSignup();
    if (!signup?.verificationToken) return { ok: false, error: "이메일 인증이 끝났습니다. 새 코드를 받아 다시 인증해 주세요." };
    result = await callApi("POST", "/studio/phone-verifications", { body: { phone: digits, verificationToken: signup.verificationToken } });
  } else {
    const token = await sessionToken();
    if (!token) return { ok: false, error: "로그인이 끝났습니다. 다시 로그인해 주세요." };
    result = await callApi("POST", "/studio/me/phone-verifications", { body: { phone: digits }, token });
  }
  if (result.ok) {
    await startPhoneCheck({ phone: digits, verificationId: result.data.verificationId });
    const shown = formatPhone(digits);
    return {
      ok: true,
      phone: shown,
      secondsLeft: secondsUntil(result.data.expiresAt),
      resendIn: secondsUntil(result.data.resendAvailableAt),
      toast: `${shown}로 인증번호를 보냈습니다.`,
    };
  }
  switch (result.problem.code) {
    case "PHONE_ALREADY_REGISTERED":
      return { ok: false, error: "다른 계정이 쓰는 휴대전화 번호입니다." };
    case "SMS_UNAVAILABLE":
      return {
        ok: false,
        unavailable: true,
        error:
          mode === "signup"
            ? "지금은 인증 문자를 보낼 수 없습니다. 번호 없이 가입을 마치고 나중에 인증해 주세요."
            : "지금은 인증 문자를 보낼 수 없습니다. 나중에 다시 인증해 주세요.",
      };
    case "RATE_LIMITED":
      return { ok: false, error: `인증번호를 자주 요청했습니다. ${waitText(result.retryAfter)} 뒤 다시 받아 주세요.` };
    case "VALIDATION_FAILED":
      // The format is checked above, so the API refuses the account's own number here.
      return { ok: false, error: mode === "account" ? "지금 쓰는 번호입니다." : "휴대전화 번호를 010-1234-5678처럼 입력해 주세요." };
    case "UNAUTHENTICATED":
      return {
        ok: false,
        error: mode === "signup" ? "이메일 인증한 지 30분이 지났습니다. 새 코드를 받아 다시 인증해 주세요." : "로그인이 끝났습니다. 다시 로그인해 주세요.",
      };
  }
  return { ok: false, error: failed };
}

// R56: five attempts in three minutes. The token goes into the cookie, never to the browser.
export async function confirmPhoneCode(code: string): Promise<ConfirmResult> {
  const check = await readPhoneCheck();
  if (!check) return { ok: false, error: "인증번호를 다시 받아 주세요.", restart: true };
  const result = await callApi<VerificationToken>(
    "POST",
    `/studio/phone-verifications/${encodeURIComponent(check.verificationId)}/confirm`,
    { body: { verificationCode: code.trim() } },
  );
  if (result.ok) {
    await keepPhoneToken(check, result.data.verificationToken, result.data.expiresAt);
    return { ok: true, phone: formatPhone(check.phone), toast: "휴대전화 번호를 인증했습니다." };
  }
  switch (result.problem.code) {
    case "VERIFICATION_CODE_MISMATCH": {
      const remaining = result.problem.remainingAttempts ?? 0;
      return remaining > 0
        ? { ok: false, error: `인증번호가 맞지 않습니다. ${remaining}번 더 입력할 수 있습니다.` }
        : { ok: false, error: "입력 횟수를 모두 썼습니다. 인증번호를 다시 받아 주세요." };
    }
    case "VERIFICATION_EXPIRED":
      return { ok: false, error: "이 인증번호는 더 쓸 수 없습니다. 다시 받아 주세요." };
    case "NOT_FOUND":
      await endPhoneCheck();
      return { ok: false, error: "인증번호를 다시 받아 주세요.", restart: true };
    case "VALIDATION_FAILED":
      return { ok: false, error: "문자로 받은 여섯 자리 숫자를 입력해 주세요." };
  }
  return { ok: false, error: failed };
}

// 변경: forgets the number being checked, so another can be typed.
export async function changePhone(): Promise<void> {
  await endPhoneCheck();
}

export interface CampusOption {
  campusId: string;
  name: string;
}

// D36: the picker's school search. Nothing is found for a failure, so the list just stays empty.
export async function searchCampuses(query: string): Promise<CampusOption[]> {
  const words = query.trim().slice(0, 60);
  if (!words) return [];
  const result = await callApi<Campus[]>("GET", `/studio/campuses?query=${encodeURIComponent(words)}`);
  return result.ok ? result.data.map(({ campusId, name }) => ({ campusId, name })) : [];
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// R63: the chosen campus's departments in Korean order.
export async function listDepartments(campusId: string): Promise<string[]> {
  if (!uuid.test(campusId)) return [];
  const result = await callApi<Department[]>("GET", `/studio/campuses/${encodeURIComponent(campusId)}/departments`);
  return result.ok ? result.data.map((department) => department.name) : [];
}
