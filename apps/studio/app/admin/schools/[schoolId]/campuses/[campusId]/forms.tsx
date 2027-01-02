"use client";

import { useActionState } from "react";
import type { FormState } from "../../../../../../lib/messages";
import { Field, Notice, Submit } from "../../../../../ui/form";
import { addDepartment, removeDepartment, renameDepartment } from "./actions";

const empty: FormState = {};

function Done({ state }: { state: FormState }) {
  return state.done ? <p role="status" className="a-done">{state.done}</p> : null;
}

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// One department: its row opens the form that renames it, and taking it off the list (R63).
export function DepartmentFold({ schoolId, campusId, name }: { schoolId: string; campusId: string; name: string }) {
  const [state, action, pending] = useActionState(renameDepartment.bind(null, schoolId, campusId, name), empty);
  const [removed, remove, removing] = useActionState(removeDepartment.bind(null, schoolId, campusId, name), empty);
  return (
    <details className="a-fold">
      <summary>
        <span className="a-fold-text">
          <b>{name}</b>
        </span>
        <Chevron />
      </summary>
      <form action={action} aria-label={`${name} 고치기`}>
        <Field
          label="학과 이름" name="name" required maxLength={60} hint="데이터가 20자에서 자른 이름은 학교 안내의 이름으로 고칩니다."
          defaultValue={state.values?.name ?? name} error={state.fields?.name}
        />
        <Notice state={state} />
        <Done state={state} />
        <Submit pending={pending} idle="저장" busy="저장하는 중" />
      </form>
      <form action={remove} className="s-link-line">
        <button type="submit" className="s-link" disabled={removing}>{removing ? "빼는 중" : "이 학과 빼기"}</button>
        <Notice state={removed} />
        <Done state={removed} />
      </form>
    </details>
  );
}

export function DepartmentAddForm({ schoolId, campusId }: { schoolId: string; campusId: string }) {
  const [state, action, pending] = useActionState(addDepartment.bind(null, schoolId, campusId), empty);
  return (
    <form action={action} className="a-section" aria-labelledby="department-add">
      <h3 id="department-add">학과 더하기</h3>
      <Field
        label="학과 이름" name="name" required maxLength={60} placeholder="실용음악과"
        hint="학생이 목록에서 학과를 찾지 못했다고 알려 오면 여기서 더합니다."
        defaultValue={state.values?.name} error={state.fields?.name}
      />
      <Notice state={state} />
      <Done state={state} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}
