"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "../../lib/messages";
import { Field, Notice, Submit } from "../form-parts";
import { confirmCode, createAccount, requestCode, resendCode, restartSignup } from "./actions";

const empty: FormState = {};

function Step({ number, title }: { number: number; title: string }) {
  return <p className="step" aria-label={`3단계 중 ${number}단계`}>{number} / 3 · {title}</p>;
}

export function EmailStep() {
  const [state, action, pending] = useActionState(requestCode, empty);
  return (
    <form action={action} className="stage-form">
      <Step number={1} title="이메일 인증" />
      <Notice state={state} />
      <Field
        label="이메일" name="email" type="email" autoComplete="email" required maxLength={254}
        hint="이 주소로 여섯 자리 인증 코드를 보내요." defaultValue={state.values?.email} error={state.fields?.email}
      />
      <Submit pending={pending} idle="인증 코드 받기" busy="보내는 중" />
      <p className="form-links">이미 계정이 있나요? <Link href="/login">로그인</Link></p>
    </form>
  );
}

function OtherEmail() {
  return (
    <form action={restartSignup}>
      <button type="submit" className="link-button">다른 이메일로 하기</button>
    </form>
  );
}

function Resend({ emphasized }: { emphasized?: boolean }) {
  const [state, action, pending] = useActionState(resendCode, empty);
  return (
    <form action={action} className="inline-form">
      <Notice state={state} />
      <button type="submit" className={emphasized ? "button" : "link-button"} disabled={pending}>
        {pending ? "보내는 중" : "새 코드 받기"}
      </button>
    </form>
  );
}

export function CodeStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmCode, empty);
  return (
    <div className="stage-form">
      <Step number={2} title="인증 코드 입력" />
      <p className="form-note">
        <span className="email">{email}</span>(으)로 보낸 여섯 자리 코드를 10분 안에 입력하세요.
      </p>
      <form action={action} className="stage-form">
        <Notice state={state} />
        <Field
          label="인증 코드" name="verificationCode" inputMode="numeric" autoComplete="one-time-code" required
          pattern="[0-9]{6}" maxLength={6} error={state.fields?.verificationCode}
        />
        <Submit pending={pending} idle="확인" busy="확인하는 중" />
      </form>
      <div className="form-row">
        <Resend emphasized={state.resendHint} />
        <OtherEmail />
      </div>
    </div>
  );
}

export function AccountStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(createAccount, empty);
  return (
    <div className="stage-form">
      <Step number={3} title="이름과 비밀번호" />
      <p className="form-note"><span className="email">{email}</span> 인증을 마쳤어요.</p>
      <form action={action} className="stage-form">
        <Notice state={state} />
        <Field
          label="이름" name="name" autoComplete="name" required maxLength={50} hint="동아리 구성원에게 보이는 이름이에요."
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
      <div className="form-row">
        {state.resendHint && <Resend emphasized />}
        <OtherEmail />
      </div>
    </div>
  );
}
