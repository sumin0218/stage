"use client";

import { ColorCard, type Tone } from "@stage/ui";
import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "../../lib/messages";
import { CodeField, Field, Notice, Submit } from "../form-parts";
import { confirmCode, createAccount, requestCode, resendCode, restartSignup } from "./actions";

const empty: FormState = {};

const stepList: { label: string; tone: Tone }[] = [
  { label: "이메일 인증", tone: "red" },
  { label: "인증 코드", tone: "green" },
  { label: "이름과 비밀번호", tone: "purple" },
];

// The three steps of sign-up as boxes on the page. The current one is filled white; a finished one
// shows a check mark. Each step's card takes the step's tone.
export function Steps({ current }: { current: number }) {
  return (
    <ol className="steps" aria-label="계정 만들기 단계">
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

export function EmailStep() {
  const [state, action, pending] = useActionState(requestCode, empty);
  return (
    <>
      <ColorCard tone={stepList[0].tone} title="계정 만들기" mascot="envelope">
        <p className="form-note">동아리에서 공연을 준비하는 사람을 위한 계정이에요. 관객은 계정 없이 예매할 수 있어요.</p>
        <form action={action} className="stage-form">
          <Notice state={state} />
          <Field
            label="이메일" name="email" type="email" autoComplete="email" required maxLength={254}
            placeholder="name@example.com" hint="이 주소로 여섯 자리 인증 코드를 보내요."
            defaultValue={state.values?.email} error={state.fields?.email}
          />
          <Submit pending={pending} idle="인증 코드 받기" busy="보내는 중" />
        </form>
      </ColorCard>
      <p className="form-links">이미 계정이 있나요? <Link href="/login">로그인</Link></p>
    </>
  );
}

function OtherEmail() {
  return (
    <form action={restartSignup}>
      <button type="submit" className="link-button">이메일 수정</button>
    </form>
  );
}

function Resend({ emphasized }: { emphasized?: boolean }) {
  const [state, action, pending] = useActionState(resendCode, empty);
  return (
    <form action={action} className="inline-form">
      <Notice state={state} />
      <button type="submit" className={emphasized ? "button button-quiet" : "link-button"} disabled={pending}>
        {pending ? "보내는 중" : "코드 다시 받기"}
      </button>
    </form>
  );
}

export function CodeStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmCode, empty);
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

export function AccountStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(createAccount, empty);
  return (
    <>
      <ColorCard tone={stepList[2].tone} title="이름과 비밀번호" mascot="mic">
        <p className="form-note"><span className="email">{email}</span> 인증을 마쳤어요.</p>
        <form action={action} className="stage-form">
          <Notice state={state} />
          <Field
            label="이름" name="name" autoComplete="name" required maxLength={50} hint="동아리 구성원 목록에 나오는 이름이에요."
            defaultValue={state.values?.name} error={state.fields?.name}
          />
          <Field
            label="비밀번호" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128}
            hint="8자 이상" error={state.fields?.password}
          />
          <Field
            label="비밀번호 확인" name="passwordConfirm" type="password" autoComplete="new-password" required
            minLength={8} maxLength={128} error={state.fields?.passwordConfirm}
          />
          <Submit pending={pending} idle="계정 만들기" busy="만드는 중" />
        </form>
      </ColorCard>
      <div className="form-row">
        {state.resendHint && <Resend emphasized />}
        <OtherEmail />
      </div>
    </>
  );
}
