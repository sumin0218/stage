"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { callApi, type AdminClub } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../../lib/messages";

// S184 연결 저장 (UC-41).
export async function linkCampus(clubId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { campusId: text(form, "campusId") };
  const result = await callApi<AdminClub>("PUT", `/admin/clubs/${encodeURIComponent(clubId)}/campus`, { token, body: values });
  if (result.ok) {
    revalidatePath(`/admin/clubs/${encodeURIComponent(clubId)}/school`);
    revalidatePath("/admin");
    return { done: `학교 연결을 저장했습니다. ${result.data.name} · ${result.data.campus?.name ?? ""}` };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
    case "NOT_FOUND":
      notFound();
    case "REFERENCE_NOT_FOUND":
      return { error: "목록에 없는 학교입니다. 다시 골라 주세요.", fields: { campusId: "학교를 골라 주세요." }, values };
  }
  return { ...(commonFailure(result, { campusId: "학교를 골라 주세요." }) ?? unexpected()), values };
}
