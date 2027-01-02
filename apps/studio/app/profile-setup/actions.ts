"use server";

import { redirect } from "next/navigation";
import { callApi, type AccountProfile } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { endPhoneCheck, readPhoneCheck } from "../../lib/cookies";
import { commonFailure, text, unexpected, type FormState } from "../../lib/messages";
import { schoolFrom } from "../../lib/profile-form";
import { safeNext } from "./next";

// Saves what profile setup asks for. The phone goes only with a new phone token; a number already on the
// account stays as it is (D49).
export async function saveProfile(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const name = text(form, "name");
  const birthDate = text(form, "birthDate");
  const values = { name, birthDate };
  const phoneToken = (await readPhoneCheck())?.phoneToken;
  if (!phoneToken && text(form, "phoneVerified") !== "1" && text(form, "phoneSkipped") !== "1") {
    return { error: "입력한 내용을 확인해 주세요.", fields: { phone: "휴대전화 번호를 인증해 주세요." }, values };
  }
  const school = schoolFrom(form);
  const result = await callApi<AccountProfile>("PATCH", "/studio/me/profile", {
    token,
    body: {
      name,
      birthDate,
      ...(phoneToken ? { phoneVerificationToken: phoneToken } : {}),
      ...(school ? { school } : {}),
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
  redirect(safeNext(text(form, "next")));
}
