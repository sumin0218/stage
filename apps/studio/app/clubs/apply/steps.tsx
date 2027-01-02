"use client";

import Image from "next/image";
import Link from "next/link";
import { clubGenreNames, clubGenres } from "@stage/ui";
import { useActionState, useId, type InputHTMLAttributes } from "react";
import type { Campus, MyClubApplication } from "../../../lib/api";
import type { FormState } from "../../../lib/messages";
import { AccountIntro, AccountSteps } from "../../account-frame";
import { CodeCells, Labeled, Notice, Submit } from "../../ui/form";
import {
  confirmSchoolCode,
  reapplyApplication,
  requestSchoolCode,
  resendSchoolCode,
  restartSchoolCheck,
  submitApplication,
} from "./actions";

const empty: FormState = {};
const stepNames = ["학교 메일", "인증 코드", "신청 내용"];

export function ApplySteps({ current }: { current: number }) {
  return <AccountSteps current={current} names={stepNames} label="동아리 등록 신청 단계" />;
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string; error?: string };

function Field({ label, hint, error, ...input }: InputProps) {
  return (
    <Labeled label={label} hint={hint} error={error}>
      {(described) => (
        <input className="s-input" aria-invalid={error ? true : undefined} aria-describedby={described} {...input} />
      )}
    </Labeled>
  );
}

function TextBox({ label, name, error, defaultValue, required, maxLength }: {
  label: string;
  name: string;
  error?: string;
  defaultValue?: string;
  required?: boolean;
  maxLength: number;
}) {
  return (
    <Labeled label={label} error={error}>
      {(described) => (
        <textarea
          className="s-input" name={name} required={required} maxLength={maxLength} defaultValue={defaultValue}
          aria-invalid={error ? true : undefined} aria-describedby={described}
        />
      )}
    </Labeled>
  );
}

// S092
export function SchoolEmailStep({ expired }: { expired?: boolean }) {
  const [state, action, pending] = useActionState(requestSchoolCode, empty);
  const shown: FormState = state.error || !expired
    ? state
    : { error: "학교 메일을 인증한 지 30분이 지났습니다. 다시 인증해 주세요." };
  return (
    <>
      <AccountIntro title="동아리 등록 신청" mascot="envelope">
        학교 메일과 동아리 홈페이지, 인스타그램을 확인합니다.<br />승인되면 신청자가 동아리 대표가 됩니다.
      </AccountIntro>
      <form action={action}>
        <Notice state={shown} />
        <Field
          label="학교 메일" name="email" type="email" autoComplete="email" required maxLength={254}
          placeholder="name@school.ac.kr" hint="학교 목록에 있는 학교의 메일만 사용할 수 있습니다."
          defaultValue={state.values?.email} error={state.fields?.email}
        />
        <Submit pending={pending} idle="인증 코드 받기" busy="보내는 중" />
      </form>
      <p className="s-link-line"><Link href="/" className="s-link">스튜디오 홈으로</Link></p>
    </>
  );
}

function OtherEmail() {
  return (
    <form action={restartSchoolCheck}>
      <button type="submit" className="s-link">이메일 수정</button>
    </form>
  );
}

function Resend() {
  const [state, action, pending] = useActionState(resendSchoolCode, empty);
  return (
    <form action={action}>
      <button type="submit" className="s-link" disabled={pending}>{pending ? "보내는 중" : "코드 다시 받기"}</button>
      <Notice state={state} />
    </form>
  );
}

// S093
export function SchoolCodeStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmSchoolCode, empty);
  return (
    <>
      <AccountIntro title="인증 코드 입력" mascot="letter">
        <span className="email">{email}</span>으로 보낸<br />여섯 자리를 10분 안에 입력하세요.
      </AccountIntro>
      <form action={action}>
        <Notice state={state} />
        <CodeCells label="인증 코드" name="verificationCode" error={state.fields?.verificationCode} />
        <Submit pending={pending} idle="인증 코드 확인" busy="확인하는 중" />
      </form>
      <div className="s-row">
        <Resend />
        <OtherEmail />
      </div>
    </>
  );
}

// The school, chosen from the campuses the verified email fits (D56, R61). With one it is chosen
// already; with none the email's school left the list, and another email is the way on.
function CampusSelect({ campuses, value, error }: { campuses: Campus[]; value?: string; error?: string }) {
  const chosen = value ?? (campuses.length === 1 ? campuses[0]!.campusId : "");
  return (
    <Labeled
      label="학교" error={error}
      hint={campuses.length === 0 ? "이 메일의 학교를 학교 목록에서 찾지 못했습니다. 학교 메일을 바꿔 주세요." : undefined}
    >
      {(described) => (
        <select
          key={chosen} className="s-input" name="campusId" required defaultValue={chosen} disabled={campuses.length === 0}
          aria-invalid={error ? true : undefined} aria-describedby={described}
        >
          <option value="" disabled>캠퍼스를 골라 주세요</option>
          {campuses.map((campus) => <option key={campus.campusId} value={campus.campusId}>{campus.name}</option>)}
        </select>
      )}
    </Labeled>
  );
}

// S094. The two halves of the mockup are one column with a line between them on the PC. The genre
// (D34) starts at 힙합 as the mockup's does, and the club keeps it once approved (정할 것 26). The school
// is a campus of the school list (D56). 학교 메일 수정 submits a form outside this one, since forms do
// not nest.
export function ApplicationStep({ email, campuses }: { email: string; campuses: Campus[] }) {
  const [state, action, pending] = useActionState(submitApplication, empty);
  const restart = useId();
  return (
    <>
      <form action={action} className="s-pair" aria-label="동아리 등록 신청서">
        <div>
          <ApplySteps current={3} />
          <h2 className="s-pair-title">신청 내용</h2>
          <p className="s-sub">학교 메일 인증 후 30분 안에 신청해 주세요.</p>
          <p className="s-note">✓ <span className="email">{email}</span> 인증 완료</p>
          <Field
            label="동아리 이름" name="name" required maxLength={50} autoComplete="organization"
            defaultValue={state.values?.name} error={state.fields?.name}
          />
          {/* React resets the form after the action, and a select takes defaultValue only when it mounts: the key
              mounts it again with the value sent, as the inputs keep theirs. */}
          <Labeled label="장르" error={state.fields?.genre}>
            {(described) => (
              <select
                key={state.values?.genre} className="s-input" name="genre" required
                defaultValue={state.values?.genre ?? clubGenres[0]}
                aria-invalid={state.fields?.genre ? true : undefined} aria-describedby={described}
              >
                {clubGenres.map((genre) => <option key={genre} value={genre}>{clubGenreNames[genre]}</option>)}
              </select>
            )}
          </Labeled>
          <Field
            label="동아리 주소" name="slug" required maxLength={60} autoCapitalize="none" spellCheck={false}
            pattern="\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\s*" hint="영문 소문자, 숫자, 하이픈으로 최대 60자"
            defaultValue={state.values?.slug} error={state.fields?.slug}
          />
          <TextBox
            label="소개 (선택)" name="description" maxLength={1000}
            defaultValue={state.values?.description} error={state.fields?.description}
          />
        </div>
        <div>
          <CampusSelect campuses={campuses} value={state.values?.campusId} error={state.fields?.campusId} />
          <Field
            label="홈페이지 주소" name="homepageUrl" type="url" inputMode="url" required maxLength={500}
            autoCapitalize="none" spellCheck={false} placeholder="https://"
            defaultValue={state.values?.homepageUrl} error={state.fields?.homepageUrl}
          />
          <Field
            label="인스타그램 주소" name="instagramUrl" type="url" required maxLength={500}
            autoCapitalize="none" spellCheck={false} placeholder="https://instagram.com/동아리계정"
            defaultValue={state.values?.instagramUrl} error={state.fields?.instagramUrl}
          />
          <small className="s-field-tip">
            관리자가 학교 메일과 함께 이 두 곳에서 동아리와 신청자의 직책을 확인합니다. 승인되면 동아리 홈과 공개 페이지에 링크로 보입니다.
          </small>
          <TextBox
            label="신청 메모 · 직책과 임기" name="note" required maxLength={1000}
            defaultValue={state.values?.note} error={state.fields?.note}
          />
          <small className="s-field-privacy">학교 메일과 신청 메모는 신청자와 관리자만 볼 수 있습니다.</small>
          <Notice state={state} />
          <Submit pending={pending} idle="등록 신청" busy="신청하는 중" disabled={campuses.length === 0} />
          <p className="s-link-line">
            <button type="submit" form={restart} className="s-link">학교 메일 수정</button>
          </p>
        </div>
      </form>
      <form id={restart} action={restartSchoolCheck} hidden />
    </>
  );
}

// S096. The rejected application with its reason, and the links to fix. Everything else, and the
// verified school email, carries over (R54, 정할 것 10). 다른 내용으로 새로 신청 is not in the mockup: it is
// the way to change the name or the address, which this form does not hold. An application filed before
// the school list has no campus, so it picks one here (D56).
export function ReapplyForm({ application, campuses }: { application: MyClubApplication; campuses: Campus[] }) {
  const [state, action, pending] = useActionState(reapplyApplication.bind(null, application.applicationId), empty);
  return (
    <form action={action} className="s-pair s-pair-fix" aria-label="반려된 신청 고치기">
      <div>
        <h2 className="s-pair-title">신청 내용을 수정해 주세요</h2>
        <p className="s-sub">{application.name} · {application.schoolName}</p>
        <div className="s-mx s-mx-fix">
          <Image src="/flow/received.svg" width={132} height={119} alt="" unoptimized />
        </div>
        <p className="s-attention-box"><span className="sr-only">반려 이유: </span>{application.rejectReason}</p>
      </div>
      <div>
        {!application.campus && <CampusSelect campuses={campuses} value={state.values?.campusId} error={state.fields?.campusId} />}
        <Field
          label="홈페이지 주소" name="homepageUrl" type="url" inputMode="url" required maxLength={500}
          autoCapitalize="none" spellCheck={false} placeholder="https://"
          defaultValue={state.values?.homepageUrl ?? application.homepageUrl ?? ""} error={state.fields?.homepageUrl}
        />
        <Field
          label="인스타그램 주소" name="instagramUrl" type="url" required maxLength={500}
          autoCapitalize="none" spellCheck={false} placeholder="https://instagram.com/동아리계정"
          defaultValue={state.values?.instagramUrl ?? application.instagramUrl ?? ""} error={state.fields?.instagramUrl}
        />
        <Field
          label="회장 소개 게시물" name="presidentPostLink" type="url" maxLength={500}
          autoCapitalize="none" spellCheck={false} placeholder="https://"
          defaultValue={state.values?.presidentPostLink ?? application.presidentPostLink ?? ""}
          error={state.fields?.presidentPostLink}
        />
        <Notice state={state} />
        <Submit pending={pending} idle="다시 신청" busy="신청하는 중" />
        <p className="s-link-line"><Link href="/clubs/apply?new=1" className="s-link">다른 내용으로 새로 신청</Link></p>
      </div>
    </form>
  );
}
