"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { AdminSchoolDetail } from "../../../../lib/api";
import { regions } from "../../../../lib/labels";
import type { FormState } from "../../../../lib/messages";
import { Field, Labeled, Notice, Submit } from "../../../ui/form";
import { addCampus, putDomain, removeDomain, renameSchool, updateCampus } from "./actions";

type Campus = AdminSchoolDetail["campuses"][number];
type Domain = AdminSchoolDetail["emailDomains"][number];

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

function RegionSelect({ value, error }: { value: string; error?: string }) {
  return (
    <Labeled label="시·도 (선택)" error={error}>
      {(described) => (
        <select key={value} className="s-input" name="region" defaultValue={value} aria-invalid={error ? true : undefined} aria-describedby={described}>
          <option value="">정하지 않음</option>
          {regions.map((region) => <option key={region} value={region}>{region}</option>)}
        </select>
      )}
    </Labeled>
  );
}

function CampusSelect({ campuses, value, label }: { campuses: Campus[]; value: string; label: string }) {
  return (
    <Labeled label={label}>
      {(described) => (
        <select key={value} className="s-input" name="campusId" defaultValue={value} aria-describedby={described}>
          <option value="">모든 캠퍼스</option>
          {campuses.map((campus) => <option key={campus.campusId} value={campus.campusId}>{campus.name}</option>)}
        </select>
      )}
    </Labeled>
  );
}

// One campus: its row opens the form that renames it or sets its 시·도, and the way to its department
// list (R63). An empty name makes it the school's unnamed campus, which reads as the school itself (R62).
export function CampusFold({ schoolId, campus }: { schoolId: string; campus: Campus }) {
  const [state, action, pending] = useActionState(updateCampus.bind(null, schoolId, campus.campusId), empty);
  return (
    <details className="a-fold">
      <summary>
        <span className="a-fold-text">
            <b>{campus.campusName ?? "이름 없는 캠퍼스"}</b>
            <small>{campus.region ?? "시·도 없음"} · 연결 동아리 {campus.clubCount}개 · 학과 {campus.departmentCount}개</small>
        </span>
        <Chevron />
      </summary>
      <form action={action} aria-label={`${campus.name} 고치기`}>
        <Labeled label="캠퍼스 이름" hint="비우면 학교 이름만 보입니다. 캠퍼스가 하나인 학교에 씁니다." error={state.fields?.campusName}>
          {(described) => (
            <input
              className="s-input" name="campusName" maxLength={40} defaultValue={state.values?.campusName ?? campus.campusName ?? ""}
              aria-invalid={state.fields?.campusName ? true : undefined} aria-describedby={described}
            />
          )}
        </Labeled>
        <RegionSelect value={state.values?.region ?? campus.region ?? ""} error={state.fields?.region} />
        <Notice state={state} />
        <Done state={state} />
        <Submit pending={pending} idle="저장" busy="저장하는 중" />
      </form>
      <Link href={`/admin/schools/${encodeURIComponent(schoolId)}/campuses/${encodeURIComponent(campus.campusId)}`} className="a-row">
        <span>
          <b>학과 목록</b>
          <small>학과 {campus.departmentCount}개 · 찾기, 더하기, 고치기</small>
        </span>
        <Chevron />
      </Link>
    </details>
  );
}

export function CampusAddForm({ schoolId }: { schoolId: string }) {
  const [state, action, pending] = useActionState(addCampus.bind(null, schoolId), empty);
  return (
    <form action={action} className="a-section" aria-labelledby="campus-add">
      <h3 id="campus-add">캠퍼스 더하기</h3>
      <Field
        label="캠퍼스 이름" name="campusName" required maxLength={40} placeholder="국제캠퍼스"
        defaultValue={state.values?.campusName} error={state.fields?.campusName}
      />
      <RegionSelect value={state.values?.region ?? ""} error={state.fields?.region} />
      <Notice state={state} />
      <Done state={state} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}

// One mail domain: the campus it is narrowed to, or every campus, and taking it off (R61).
export function DomainFold({ schoolId, domain, campuses }: { schoolId: string; domain: Domain; campuses: Campus[] }) {
  const [state, action, pending] = useActionState(putDomain.bind(null, schoolId, domain.domain), empty);
  const [removed, remove, removing] = useActionState(removeDomain.bind(null, schoolId, domain.domain), empty);
  const narrowed = campuses.find((campus) => campus.campusId === domain.campusId);
  return (
    <details className="a-fold">
      <summary>
        <span className="a-fold-text">
            <b className="email">{domain.domain}</b>
            <small>{narrowed ? `${narrowed.name}만` : "모든 캠퍼스"}</small>
        </span>
        <Chevron />
      </summary>
      <form action={action} aria-label={`${domain.domain} 고치기`}>
        <CampusSelect campuses={campuses} value={state.values?.campusId ?? domain.campusId ?? ""} label="맞는 캠퍼스" />
        <Notice state={state} />
        <Done state={state} />
        <Submit pending={pending} idle="저장" busy="저장하는 중" />
      </form>
      <form action={remove} className="s-link-line">
        <button type="submit" className="s-link" disabled={removing}>{removing ? "빼는 중" : "이 도메인 빼기"}</button>
        <Notice state={removed} />
        <Done state={removed} />
      </form>
    </details>
  );
}

export function DomainAddForm({ schoolId, campuses }: { schoolId: string; campuses: Campus[] }) {
  const [state, action, pending] = useActionState(putDomain.bind(null, schoolId, null), empty);
  return (
    <form action={action} aria-labelledby="domain-add">
      <h3 id="domain-add" className="sr-only">메일 도메인 더하기</h3>
      <Field
        label="메일 도메인 더하기" name="emailDomain" required maxLength={253} autoCapitalize="none" spellCheck={false}
        placeholder="mail.stage.ac.kr" hint="이 도메인과 그 아래 도메인의 메일로 신청할 수 있습니다."
        defaultValue={state.values?.emailDomain} error={state.fields?.emailDomain}
      />
      {campuses.length > 1 && <CampusSelect campuses={campuses} value={state.values?.campusId ?? ""} label="맞는 캠퍼스" />}
      <Notice state={state} />
      <Done state={state} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}

export function RenameForm({ schoolId, name }: { schoolId: string; name: string }) {
  const [state, action, pending] = useActionState(renameSchool.bind(null, schoolId), empty);
  return (
    <form action={action} className="a-section" aria-labelledby="school-rename">
      <h3 id="school-rename">학교 이름</h3>
      <Field
        label="학교명" name="name" required maxLength={60} defaultValue={state.values?.name ?? name} error={state.fields?.name}
      />
      <Notice state={state} />
      <Done state={state} />
      <Submit pending={pending} idle="저장" busy="저장하는 중" />
    </form>
  );
}
