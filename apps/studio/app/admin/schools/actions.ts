"use server";

import { notFound, redirect } from "next/navigation";
import { callApi, type AdminSchoolDetail } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

const domainRule = "khu.ac.kr처럼 학교 메일의 @ 뒤를 적어 주세요.";

// S183 학교 등록 (UC-41). A new school opens on its own page, where campuses and domains are added.
export async function createSchool(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { name: text(form, "name"), emailDomain: text(form, "emailDomain") };
  const result = await callApi<AdminSchoolDetail>("POST", "/admin/schools", { token, body: values });
  if (result.ok) redirect(`/admin/schools/${encodeURIComponent(result.data.schoolId)}`);
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
      notFound();
    case "ALREADY_EXISTS":
      return { error: "이미 목록에 있는 학교입니다. 위에서 찾아 주세요.", fields: { name: "다른 이름을 적어 주세요." }, values };
  }
  const state = commonFailure(result, { name: "학교명을 60자까지 적어 주세요.", emailDomain: domainRule }) ?? unexpected();
  return { ...state, values };
}
