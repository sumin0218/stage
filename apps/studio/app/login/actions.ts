"use server";

import { redirect } from "next/navigation";
import { callApi, type AccountProfile, type Session } from "../../lib/api";
import { keepSession, takeReturnTo } from "../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../lib/messages";

export async function login(_previous: FormState, form: FormData): Promise<FormState> {
  const email = text(form, "email");
  const result = await callApi<Session>("POST", "/studio/sessions", {
    body: { email, password: text(form, "password") },
  });
  if (!result.ok) {
    const values = { email };
    if (result.problem.code === "INVALID_CREDENTIALS") return { error: "이메일이나 비밀번호가 맞지 않습니다.", values };
    const state =
      commonFailure(result, { email: "이메일 형식을 확인해 주세요.", password: "비밀번호는 128자까지입니다." }) ??
      unexpected();
    return { ...state, values };
  }
  await keepSession(result.data.sessionToken);
  // Back to the join link that sent the user here, if any (UC-29). An account without a confirmed phone
  // or a birth date finishes its profile first, or skips it (ADR 0018).
  const next = (await takeReturnTo()) ?? "/";
  const profile = await callApi<AccountProfile>("GET", "/studio/me/profile", { token: result.data.sessionToken });
  if (profile.ok && profile.data.needsProfileSetup) redirect(`/profile-setup?next=${encodeURIComponent(next)}`);
  redirect(next);
}
