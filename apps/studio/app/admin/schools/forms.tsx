"use client";

import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { Field, Notice, Submit } from "../../ui/form";
import { createSchool } from "./actions";

const empty: FormState = {};

// S183 학교 등록: the name and one mail domain. The school starts with one campus without a name.
export function SchoolCreateForm() {
  const [state, action, pending] = useActionState(createSchool, empty);
  return (
    <form action={action} className="a-section" aria-labelledby="school-create">
      <h3 id="school-create">학교 등록</h3>
      <Field
        label="학교명" name="name" required maxLength={60} placeholder="스테이지대학교"
        defaultValue={state.values?.name} error={state.fields?.name}
      />
      <Field
        label="메일 도메인" name="emailDomain" required maxLength={253} autoCapitalize="none" spellCheck={false}
        placeholder="stage.ac.kr" defaultValue={state.values?.emailDomain} error={state.fields?.emailDomain}
      />
      <Notice state={state} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}
