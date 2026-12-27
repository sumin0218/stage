"use server";

import { redirect } from "next/navigation";
import { callApi, type Club } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { commonFailure, text, unexpected, type FormState } from "../../../lib/messages";

const slugRule = "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.";

// UC-02 step 1: the account that makes the club becomes its first admin.
export async function createClub(_previous: FormState, form: FormData): Promise<FormState> {
  const token = await requireToken();
  const values = { name: text(form, "name"), slug: text(form, "slug"), description: text(form, "description") };
  // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
  const slug = values.slug.trim().toLowerCase();
  const result = await callApi<Club>("POST", "/studio/clubs", {
    token,
    body: { name: values.name, slug, description: values.description },
  });
  if (result.ok) redirect(`/clubs/${encodeURIComponent(result.data.clubId)}`);
  leaveIfSignedOut(result);
  if (result.problem.code === "ALREADY_EXISTS") {
    return {
      error: "이미 쓰이고 있는 주소 이름이에요.",
      fields: { slug: "다른 주소 이름을 정해 주세요." },
      values,
    };
  }
  const state =
    commonFailure(result, {
      name: "동아리 이름을 50자까지 적어 주세요.",
      slug: slugRule,
      description: "소개는 1000자까지예요.",
    }) ?? unexpected();
  return { ...state, values };
}
