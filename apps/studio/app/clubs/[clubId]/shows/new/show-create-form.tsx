"use client";

import { useActionState } from "react";
import type { FormState } from "../../../../../lib/messages";
import { Field, Notice, SelectField, Submit } from "../../../../form-parts";
import { ShowFields } from "../../../../shows/show-fields";
import { createShow } from "./actions";

// leads are the members of the club, the president first (UC-04 step 3).
export function ShowCreateForm({ clubId, leads }: { clubId: string; leads: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState(createShow.bind(null, clubId), {} as FormState);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <ShowFields state={state}>
        <Field
          label="공연 주소" name="slug" required maxLength={60} autoCapitalize="none" spellCheck={false}
          pattern="\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\s*"
          hint="공연 페이지 주소에 들어가는 영문 이름이에요. 동아리 안에서 겹치지 않게 영문 소문자, 숫자, 하이픈(-)으로 60자까지. 예: spring-2027"
          defaultValue={state.values?.slug} error={state.fields?.slug}
        />
        <SelectField
          label="공연 대표" name="leadAccountId" options={leads} required
          hint="이 공연을 맡아 이끄는 동아리 구성원이에요. 공연 대표는 나중에 대표가 바꿀 수 있어요."
          defaultValue={state.values?.leadAccountId || leads[0]?.value} error={state.fields?.leadAccountId}
        />
      </ShowFields>
      <Submit pending={pending} idle="공연 만들기" busy="만드는 중" />
    </form>
  );
}
