"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Field, Notice, Submit, TextArea } from "../../form-parts";
import { createClub } from "./actions";

export function ClubForm() {
  const [state, action, pending] = useActionState(createClub, {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Field
        label="동아리 이름" name="name" required maxLength={50} autoComplete="organization"
        defaultValue={state.values?.name} error={state.fields?.name}
      />
      <Field
        label="주소 이름" name="slug" required maxLength={60} autoCapitalize="none" spellCheck={false}
        pattern="\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\s*"
        hint="공연 주소에 들어가는 영문 이름이에요. 영문 소문자, 숫자, 하이픈(-)으로 60자까지. 예: rap-in"
        defaultValue={state.values?.slug} error={state.fields?.slug}
      />
      <TextArea
        label="소개 (선택)" name="description" maxLength={1000} rows={4}
        defaultValue={state.values?.description} error={state.fields?.description}
      />
      <Submit pending={pending} idle="동아리 만들기" busy="만드는 중" />
      <p className="form-links"><Link href="/">스튜디오 홈으로</Link></p>
    </form>
  );
}
