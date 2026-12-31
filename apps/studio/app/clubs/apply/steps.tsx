"use client";

import { ColorCard, type Tone } from "@stage/ui";
import { useActionState } from "react";
import type { FormState } from "../../../lib/messages";
import { CodeField, Field, Notice, Submit, TextArea } from "../../form-parts";
import { confirmSchoolCode, requestSchoolCode, resendSchoolCode, restartSchoolCheck, submitApplication } from "./actions";

const empty: FormState = {};

const stepList: { label: string; tone: Tone }[] = [
  { label: "학교 메일", tone: "blue" },
  { label: "인증 코드", tone: "green" },
  { label: "신청 내용", tone: "pink" },
];

// The three steps of a club application, drawn like the sign-up steps.
export function Steps({ current }: { current: number }) {
  return (
    <ol className="steps" aria-label="동아리 등록 신청 단계">
      {stepList.map((step, index) => {
        const number = index + 1;
        const done = number < current;
        return (
          <li key={step.label} aria-current={number === current ? "step" : undefined}>
            <span className="step-number" aria-hidden="true">{done ? "✓" : `0${number}`}</span>
            <span className="step-label">
              <span className="sr-only">{done ? `${number}단계, 마침: ` : `${number}단계: `}</span>
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function SchoolEmailStep({ expired }: { expired?: boolean }) {
  const [state, action, pending] = useActionState(requestSchoolCode, empty);
  const shown: FormState = state.error || !expired
    ? state
    : { error: "학교 메일을 인증한 지 30분이 지났어요. 다시 인증해 주세요." };
  return (
    <ColorCard tone={stepList[0].tone} title="동아리 등록 신청" mascot="envelope">
      <p className="form-note">
        STAGE 관리자가 학교 메일과 공식 SNS로 동아리와 대표를 확인한 뒤 등록해요. 승인되면 신청한 분이 동아리 대표가
        돼요.
      </p>
      <form action={action} className="stage-form">
        <Notice state={shown} />
        <Field
          label="학교 메일" name="email" type="email" autoComplete="email" required maxLength={254}
          placeholder="name@school.ac.kr" hint=".ac.kr로 끝나는 학교 메일로 여섯 자리 인증 코드를 보내요."
          defaultValue={state.values?.email} error={state.fields?.email}
        />
        <Submit pending={pending} idle="인증 코드 받기" busy="보내는 중" />
      </form>
    </ColorCard>
  );
}

function OtherEmail() {
  return (
    <form action={restartSchoolCheck}>
      <button type="submit" className="link-button">학교 메일 수정</button>
    </form>
  );
}

function Resend({ emphasized }: { emphasized?: boolean }) {
  const [state, action, pending] = useActionState(resendSchoolCode, empty);
  return (
    <form action={action} className="inline-form">
      <Notice state={state} />
      <button type="submit" className={emphasized ? "button button-quiet" : "link-button"} disabled={pending}>
        {pending ? "보내는 중" : "코드 다시 받기"}
      </button>
    </form>
  );
}

export function SchoolCodeStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmSchoolCode, empty);
  return (
    <>
      <ColorCard tone={stepList[1].tone} title="인증 코드" mascot="letter">
        <p className="form-note">
          <span className="email">{email}</span>(으)로 보낸 인증 코드 여섯 자리를 10분 안에 입력하세요.
        </p>
        <form action={action} className="stage-form">
          <Notice state={state} />
          <CodeField label="인증 코드" name="verificationCode" error={state.fields?.verificationCode} />
          <Submit pending={pending} idle="인증 코드 확인" busy="확인하는 중" />
        </form>
      </ColorCard>
      <div className="form-row">
        <Resend emphasized={state.resendHint} />
        <OtherEmail />
      </div>
    </>
  );
}

export function ApplicationStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(submitApplication, empty);
  return (
    <>
      <ColorCard tone={stepList[2].tone} title="신청 내용" mascot="speaker">
        <p className="form-note">
          <span className="email">{email}</span> 인증을 마쳤어요. 30분 안에 신청해 주세요. 학교 메일과 신청 메모는 신청한
          분과 STAGE 관리자만 봐요.
        </p>
        <form action={action} className="stage-form">
          <Notice state={state} />
          <Field
            label="동아리 이름" name="name" required maxLength={50} autoComplete="organization"
            defaultValue={state.values?.name} error={state.fields?.name}
          />
          <Field
            label="동아리 주소" name="slug" required maxLength={60} autoCapitalize="none" spellCheck={false}
            pattern="\s*[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*\s*"
            hint="공연 페이지 주소에 들어가는 영문 이름이에요. 영문 소문자, 숫자, 하이픈(-)으로 60자까지. 예: rap-in"
            defaultValue={state.values?.slug} error={state.fields?.slug}
          />
          <TextArea
            label="소개" optional name="description" maxLength={1000} rows={3}
            defaultValue={state.values?.description} error={state.fields?.description}
          />
          <Field
            label="학교 이름" name="schoolName" required maxLength={50} placeholder="경희대학교"
            defaultValue={state.values?.schoolName} error={state.fields?.schoolName}
          />
          <Field
            label="홈페이지 주소" name="homepageUrl" type="url" required maxLength={500}
            autoCapitalize="none" spellCheck={false} placeholder="https://"
            defaultValue={state.values?.homepageUrl} error={state.fields?.homepageUrl}
          />
          <Field
            label="인스타그램 주소" name="instagramUrl" type="url" required maxLength={500}
            autoCapitalize="none" spellCheck={false} placeholder="https://instagram.com/"
            hint="관리자가 학교 메일과 함께 이 두 곳에서 동아리와 신청자의 직책을 확인해요. 승인되면 동아리 홈에 링크로 보여요."
            defaultValue={state.values?.instagramUrl} error={state.fields?.instagramUrl}
          />
          <TextArea
            label="신청 메모" name="note" required maxLength={1000} rows={3}
            hint="동아리에서 맡은 직책과 임기를 적어 주세요. 예: 회장, 2027년 1학기"
            defaultValue={state.values?.note} error={state.fields?.note}
          />
          <Submit pending={pending} idle="등록 신청" busy="신청하는 중" />
        </form>
      </ColorCard>
      <div className="form-row">
        <OtherEmail />
      </div>
    </>
  );
}
