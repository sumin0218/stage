"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { callApi, type AdminSchoolDetail, type ApiResult } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../../lib/messages";

// The school detail (UC-41): its name, campuses and mail domains. Each form stays on the page and says
// what it saved; the API answers the whole school, so the page is drawn again from it.

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

const domainRule = "khu.ac.kr처럼 학교 메일의 @ 뒤를 적어 주세요.";
const pagePath = (schoolId: string) => `/admin/schools/${encodeURIComponent(schoolId)}`;
const apiPath = (schoolId: string) => `/admin/schools/${encodeURIComponent(schoolId)}`;
// An empty choice is none: a campus without a name, a campus without a 시·도, a domain for every campus.
const orNull = (value: string) => value.trim() || null;

function failure(result: Failure, fields: Record<string, string>, values: Record<string, string>): FormState {
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "FORBIDDEN":
    case "NOT_FOUND":
      notFound();
    case "ALREADY_EXISTS":
      return result.problem.field === "campusName"
        ? { error: "이 학교에 같은 이름의 캠퍼스가 있습니다. 이름 없는 캠퍼스도 학교마다 하나입니다.", fields: { campusName: "다른 이름을 적어 주세요." }, values }
        : { error: "같은 이름의 학교가 목록에 있습니다.", fields: { name: "다른 이름을 적어 주세요." }, values };
    case "REFERENCE_NOT_FOUND":
      return { error: "이 학교의 캠퍼스를 골라 주세요.", values };
  }
  return { ...(commonFailure(result, fields) ?? unexpected()), values };
}

function saved(schoolId: string, done: string): FormState {
  revalidatePath(pagePath(schoolId));
  return { done };
}

export async function renameSchool(schoolId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { name: text(form, "name") };
  const result = await callApi<AdminSchoolDetail>("PATCH", apiPath(schoolId), { token, body: values });
  if (!result.ok) return failure(result, { name: "학교명을 60자까지 적어 주세요." }, values);
  return saved(schoolId, "학교 이름을 바꿨습니다.");
}

export async function addCampus(schoolId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { campusName: text(form, "campusName"), region: text(form, "region") };
  const result = await callApi<AdminSchoolDetail>("POST", `${apiPath(schoolId)}/campuses`, {
    token,
    body: { campusName: values.campusName, region: orNull(values.region) },
  });
  if (!result.ok) return failure(result, { campusName: "캠퍼스 이름을 40자까지 적어 주세요.", region: "시·도를 골라 주세요." }, values);
  return saved(schoolId, "캠퍼스를 더했습니다.");
}

export async function updateCampus(schoolId: string, campusId: string, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { campusName: text(form, "campusName"), region: text(form, "region") };
  const result = await callApi<AdminSchoolDetail>("PATCH", `${apiPath(schoolId)}/campuses/${encodeURIComponent(campusId)}`, {
    token,
    body: { campusName: orNull(values.campusName), region: orNull(values.region) },
  });
  if (!result.ok) return failure(result, { campusName: "캠퍼스 이름을 40자까지 적어 주세요.", region: "시·도를 골라 주세요." }, values);
  return saved(schoolId, "캠퍼스를 고쳤습니다.");
}

// Adds a domain, or sets the campus an existing one is narrowed to (R61).
export async function putDomain(schoolId: string, fixed: string | null, _previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { emailDomain: fixed ?? text(form, "emailDomain"), campusId: text(form, "campusId") };
  const domain = values.emailDomain.trim().toLowerCase().replace(/^@/, "");
  if (!domain) return { error: "입력한 내용을 확인해 주세요.", fields: { emailDomain: domainRule }, values };
  const result = await callApi<AdminSchoolDetail>("PUT", `${apiPath(schoolId)}/email-domains/${encodeURIComponent(domain)}`, {
    token,
    body: { campusId: orNull(values.campusId) },
  });
  if (!result.ok) return failure(result, { emailDomain: domainRule }, fixed ? { campusId: values.campusId } : values);
  return saved(schoolId, fixed ? `${domain} 도메인을 고쳤습니다.` : `${domain} 도메인을 더했습니다.`);
}

export async function removeDomain(schoolId: string, domain: string): Promise<FormState> {
  const token = await requireToken();
  const result = await callApi<AdminSchoolDetail>("DELETE", `${apiPath(schoolId)}/email-domains/${encodeURIComponent(domain)}`, { token });
  if (!result.ok) {
    leaveIfSignedOut(result);
    if (result.problem.code === "FORBIDDEN") notFound();
    // Taken off meanwhile in another tab: the page shows the domains as they are.
    if (result.problem.code === "NOT_FOUND") return saved(schoolId, `${domain} 도메인은 이미 빠졌습니다.`);
    return commonFailure(result, {}) ?? unexpected();
  }
  return saved(schoolId, `${domain} 도메인을 뺐습니다. 이 도메인의 메일로는 더 신청할 수 없습니다.`);
}
