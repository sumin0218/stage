"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { callApi, type ApiResult, type Department } from "../../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../../../lib/messages";

// A campus's department list (UC-41 step 5, R63). Each form stays on the page and says what it saved;
// the page is drawn again from the list.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const nameRule = "학과 이름을 60자까지 적어 주세요.";
const pagePath = (schoolId: string, campusId: string) =>
  `/admin/schools/${encodeURIComponent(schoolId)}/campuses/${encodeURIComponent(campusId)}`;
const apiPath = (campusId: string) => `/admin/campuses/${encodeURIComponent(campusId)}/departments`;

function failure(result: Failure, values: Record<string, string>): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
      notFound();
    case "NOT_FOUND":
      return { error: "이 학과가 목록에 없습니다. 다른 창에서 고치거나 뺐는지 목록을 다시 확인해 주세요.", values };
    case "ALREADY_EXISTS":
      return { error: "이 캠퍼스에 같은 이름의 학과가 있습니다.", fields: { name: "다른 이름을 적어 주세요." }, values };
  }
  return { ...(commonFailure(result, { name: nameRule }) ?? unexpected()), values };
}

function saved(schoolId: string, campusId: string, done: string): FormState {
  revalidatePath(pagePath(schoolId, campusId));
  return { done };
}

export async function addDepartment(schoolId: string, campusId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { name: text(form, "name") };
  const result = await callApi<Department>("POST", apiPath(campusId), { token, body: values });
  if (!result.ok) {
    // The campus itself is not there: the page would not be either.
    if (result.problem.code === "NOT_FOUND") notFound();
    return failure(result, values);
  }
  return saved(schoolId, campusId, `학과를 더했습니다: ${result.data.name}`);
}

export async function renameDepartment(
  schoolId: string,
  campusId: string,
  name: string,
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const token = await requireToken();
  const values = { name: text(form, "name") };
  const result = await callApi<Department>("PATCH", `${apiPath(campusId)}/${encodeURIComponent(name)}`, { token, body: values });
  if (!result.ok) return failure(result, values);
  return saved(schoolId, campusId, "학과 이름을 바꿨습니다.");
}

export async function removeDepartment(schoolId: string, campusId: string, name: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<undefined>("DELETE", `${apiPath(campusId)}/${encodeURIComponent(name)}`, { token });
  if (!result.ok) {
    leaveIfSignedOut(result);
    if (result.problem.code === "FORBIDDEN") notFound();
    // Taken off meanwhile in another tab: the page shows the list as it is.
    if (result.problem.code === "NOT_FOUND") return saved(schoolId, campusId, "이미 목록에서 빠진 학과입니다.");
    return commonFailure(result, {}) ?? unexpected();
  }
  return saved(schoolId, campusId, "학과를 목록에서 뺐습니다.");
}
