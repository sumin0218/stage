"use server";

import { redirect } from "next/navigation";
import { text, type FormState } from "../../lib/messages";

// S110: the address an officer shared, or just the token at its end. Whether the link still works is for
// the join page to say (S099 or S101), so only the shape is checked here.
const linkShape = /^(?:.*\/join\/)?([A-Za-z0-9_-]{43})\/?(?:[?#].*)?$/;

export async function openJoinLink(_previous: FormState, form: FormData): Promise<FormState> {
  const value = text(form, "link").trim();
  const token = linkShape.exec(value)?.[1];
  if (!token) {
    return {
      error: "입력한 내용을 확인해 주세요.",
      fields: { link: "운영진이 공유한 가입 주소를 그대로 붙여 넣어 주세요." },
      values: { link: value },
    };
  }
  redirect(`/join/${token}`);
}
