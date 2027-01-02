"use server";

import { redirect } from "next/navigation";
import { callApi } from "../lib/api";
import { endPhoneCheck, forgetReturnTo, forgetSession, schoolCheck, sessionToken } from "../lib/cookies";
import type { FormState } from "../lib/messages";

// Ends this browser's session only. Other devices stay signed in.
// The cookie goes only once the API has deleted the session or says it has already ended. If the
// request fails, the cookie stays so the user can try again: dropping it would leave a live session
// the browser can no longer end.
export async function logout(): Promise<FormState> {
  const token = await sessionToken();
  if (token) {
    const result = await callApi("DELETE", "/studio/sessions/current", { token });
    if (!result.ok && result.problem.code !== "UNAUTHENTICATED") {
      return { error: "로그아웃하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
    }
  }
  await forgetSession();
  await schoolCheck.end();
  await endPhoneCheck();
  await forgetReturnTo();
  redirect("/");
}
