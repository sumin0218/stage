"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "../../../../../lib/messages";
import { Field, Notice, Submit } from "../../../../form-parts";
import { ShowFields } from "../../../../shows/show-fields";
import { createShow } from "./actions";

export function ShowCreateForm({ clubId }: { clubId: string }) {
  const [state, action, pending] = useActionState(createShow.bind(null, clubId), {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <ShowFields state={state}>
        <Field
          label="주소 이름" name="slug" required maxLength={60} autoCapitalize="none" spellCheck={false}
          pattern="\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\s*"
          hint="공연 주소에 들어가는 영문 이름이에요. 동아리 안에서 겹치지 않게 영문 소문자, 숫자, 하이픈(-)으로 60자까지. 예: spring-2027"
          defaultValue={state.values?.slug} error={state.fields?.slug}
        />
      </ShowFields>
      <Submit pending={pending} idle="공연 만들기" busy="만드는 중" />
      <p className="form-links"><Link href={`/clubs/${encodeURIComponent(clubId)}`}>동아리로 돌아가기</Link></p>
    </form>
  );
}
