"use server";

import { redirect } from "next/navigation";
import { callApi, type ApiResult, type EmailVerificationStarted, type Session, type VerificationToken } from "../../lib/api";
import { endSignup, keepSession, keepVerificationToken, readSignup, startSignup, takeReturnTo } from "../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../lib/messages";

// UC-01: email, then the six-digit code from the mail, then name and password.
// The page shows the step the cookies are at, so each success sets them and redirects back.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const alreadyRegistered: FormState = { error: "이미 계정이 있는 이메일입니다. 로그인해 주세요.", loginHint: true };

async function sendCode(email: string): Promise<FormState> {
  const result = await callApi<EmailVerificationStarted>("POST", "/studio/email-verifications", { body: { email } });
  if (!result.ok) {
    const values = { email };
    if (result.problem.code === "EMAIL_ALREADY_REGISTERED") return { ...alreadyRegistered, values };
    return { ...(commonFailure(result, { email: "이메일 형식을 확인해 주세요." }) ?? unexpected()), values };
  }
  // The API stores the email trimmed and lowercased; show it the same way.
  await startSignup({
    email: email.trim().toLowerCase(),
    verificationId: result.data.verificationId,
  });
  redirect("/signup");
}

// The three required agreements of S078. The screen keeps the button off until all are checked; this
// checks again for a form sent without the screen. Storing them is #183.
const agreements = ["agreeTerms", "agreePrivacy", "agreeAge"];

export async function requestCode(_previous: FormState, form: FormData): Promise<FormState> {
  const email = text(form, "email");
  if (agreements.some((name) => text(form, name) !== "on")) {
    return { error: "필수 항목에 모두 동의해 주세요.", values: { email } };
  }
  // sendCode moves on to the code step when the mail is queued. Otherwise the boxes stay checked.
  const failed = await sendCode(email);
  return { ...failed, values: { email, ...Object.fromEntries(agreements.map((name) => [name, "on"])) } };
}

export async function resendCode(): Promise<FormState> {
  const signup = await readSignup();
  if (!signup) redirect("/signup");
  return sendCode(signup.email);
}

export async function confirmCode(_previous: FormState, form: FormData): Promise<FormState> {
  const signup = await readSignup();
  if (!signup) redirect("/signup");
  const result = await callApi<VerificationToken>(
    "POST",
    `/studio/email-verifications/${encodeURIComponent(signup.verificationId)}/confirm`,
    { body: { verificationCode: text(form, "verificationCode").trim() } },
  );
  if (result.ok) {
    await keepVerificationToken(signup, result.data.verificationToken, result.data.expiresAt);
    redirect("/signup");
  }
  return codeFailure(result);
}

async function codeFailure(result: Failure): Promise<FormState> {
  switch (result.problem.code) {
    case "VERIFICATION_CODE_MISMATCH": {
      const remaining = result.problem.remainingAttempts ?? 0;
      return remaining > 0
        ? { error: `인증 코드가 맞지 않습니다. ${remaining}번 더 입력할 수 있습니다.` }
        : { error: "입력 횟수를 모두 썼습니다. 새 코드를 받아 주세요.", resendHint: true };
    }
    case "VERIFICATION_EXPIRED":
      return { error: "이 코드는 더 쓸 수 없습니다. 새 코드를 받아 주세요.", resendHint: true };
    case "NOT_FOUND":
      await endSignup();
      redirect("/signup");
  }
  return commonFailure(result, { verificationCode: "메일로 받은 여섯 자리 숫자를 입력해 주세요." }) ?? unexpected();
}

export async function createAccount(_previous: FormState, form: FormData): Promise<FormState> {
  const signup = await readSignup();
  if (!signup?.verificationToken) redirect("/signup");
  const name = text(form, "name");
  const password = text(form, "password");
  const values = { name };
  if (password !== text(form, "passwordConfirm")) {
    return { error: "입력한 내용을 확인해 주세요.", fields: { passwordConfirm: "비밀번호가 서로 다릅니다." }, values };
  }
  const result = await callApi<Session>("POST", "/studio/accounts", {
    body: { verificationToken: signup.verificationToken, name, password },
  });
  if (!result.ok) return { ...accountFailure(result), values };
  await endSignup();
  await keepSession(result.data.sessionToken);
  // Back to the join link that sent the user here, if any (UC-29).
  redirect((await takeReturnTo()) ?? "/");
}

// The cookies stay as they are, so this form stays on screen to show what happened.
function accountFailure(result: Failure): FormState {
  switch (result.problem.code) {
    case "UNAUTHENTICATED":
      return { error: "인증한 지 30분이 지났습니다. 새 코드를 받아 다시 인증해 주세요.", resendHint: true };
    case "EMAIL_ALREADY_REGISTERED":
      return alreadyRegistered;
  }
  return (
    commonFailure(result, {
      name: "이름은 1자에서 50자 사이로 입력해 주세요.",
      password: "비밀번호는 8자에서 128자 사이로 입력해 주세요.",
    }) ?? unexpected()
  );
}

// Starts over with another email.
export async function restartSignup() {
  await endSignup();
  redirect("/signup");
}
