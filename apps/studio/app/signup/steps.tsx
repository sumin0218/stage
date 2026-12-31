"use client";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import type { FormState } from "../../lib/messages";
import { AccountIntro } from "../account-frame";
import { CodeCells, Field, Notice, NotYet, Submit } from "../ui/form";
import { confirmCode, createAccount, requestCode, resendCode, restartSignup } from "./actions";

const empty: FormState = {};

const agreements = [
  { name: "agreeTerms", label: "[필수] 이용약관 동의", document: true },
  { name: "agreePrivacy", label: "[필수] 개인정보 수집·이용 동의", document: true },
  { name: "agreeAge", label: "[필수] 만 14세 이상입니다", document: false },
];

// S078. The button stays off until there is an email and all three agreements are checked. It reads the
// form itself, so what was typed before the page came alive counts, and so does the form React resets
// after an answer.
export function EmailStep() {
  const [state, action, pending] = useActionState(requestCode, empty);
  const form = useRef<HTMLFormElement>(null);
  const [ready, setReady] = useState(false);
  const check = useCallback(() => {
    const data = form.current && new FormData(form.current);
    setReady(!!data && String(data.get("email") ?? "").trim() !== "" && agreements.every(({ name }) => data.get(name) === "on"));
  }, []);
  useEffect(check, [check, state]);
  return (
    <>
      <AccountIntro title="계정 만들기" mascot="envelope">
        공연을 준비할 때 쓸 이메일을 입력하세요.<br />LIVE에서도 같은 계정으로 예매할 수 있습니다.
      </AccountIntro>
      <form action={action} ref={form} onChange={check}>
        <Notice state={state} />
        <Field
          label="이메일" name="email" type="email" autoComplete="email" required maxLength={254}
          placeholder="name@example.com" defaultValue={state.values?.email} error={state.fields?.email}
        />
        <fieldset className="s-consent" aria-label="가입 필수 동의">
          {agreements.map((agreement) => (
            <div key={agreement.name} className="s-consent-line">
              <label>
                <input type="checkbox" name={agreement.name} required defaultChecked={state.values?.[agreement.name] === "on"} />
                {agreement.label}
              </label>
              {agreement.document && (
                <NotYet label="보기" describe={`${agreement.label} 보기`} message="약관 문서는 준비 중입니다." />
              )}
            </div>
          ))}
        </fieldset>
        <Submit pending={pending} idle="인증 코드 받기" busy="보내는 중" disabled={!ready} />
      </form>
      <p className="s-link-line"><Link href="/login" className="s-link">이미 계정이 있습니다 로그인</Link></p>
    </>
  );
}

function OtherEmail() {
  return (
    <form action={restartSignup}>
      <button type="submit" className="s-link">이메일 수정</button>
    </form>
  );
}

function Resend() {
  const [state, action, pending] = useActionState(resendCode, empty);
  return (
    <form action={action}>
      <button type="submit" className="s-link" disabled={pending}>{pending ? "보내는 중" : "코드 다시 받기"}</button>
      <Notice state={state} />
    </form>
  );
}

// S079
export function CodeStep({ email }: { email: string }) {
  const [state, action, pending] = useActionState(confirmCode, empty);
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

// S080. The phone with its text message code, the birth date and the school come with #155; until then
// those fields are shown as in the mockup but cannot be filled, and the account takes the name and
// the password.
export function AccountStep() {
  const [state, action, pending] = useActionState(createAccount, empty);
  return (
    <>
      <AccountIntro title="프로필 설정" mascot="mic">이메일 인증이 완료됐습니다.</AccountIntro>
      <form action={action} className="s-profile">
        <Notice state={state} />
        <fieldset>
          <legend>기본 정보</legend>
          <Field
            label="본명" name="name" autoComplete="name" required maxLength={50} placeholder="이름"
            defaultValue={state.values?.name} error={state.fields?.name}
          />
          <PhoneRow />
          <small>문자로 받은 인증번호로 확인합니다. 예매한 공연의 운영진이 급한 안내를 할 때 이 번호로 연락합니다.</small>
          <label className="s-label">
            생년월일
            <input className="s-input" type="date" disabled />
          </label>
        </fieldset>
        <fieldset>
          <legend>학교 정보</legend>
          <SchoolButton />
        </fieldset>
        <p className="s-privacy">
          전화번호는 본인과, 내가 예매한 공연의 운영진만 볼 수 있습니다. 생년월일은 본인만 봅니다. 학교·학과·학번은 소속 동아리 안에서 보입니다.
        </p>
        <fieldset>
          <legend>로그인 정보</legend>
          <Field
            label="비밀번호" name="password" type="password" autoComplete="new-password" required minLength={8}
            maxLength={128} placeholder="8자 이상" error={state.fields?.password}
          />
          <Field
            label="비밀번호 확인" name="passwordConfirm" type="password" autoComplete="new-password" required
            minLength={8} maxLength={128} error={state.fields?.passwordConfirm}
          />
        </fieldset>
        <Submit pending={pending} idle="가입 완료" busy="만드는 중" />
      </form>
      {state.resendHint ? <div className="s-row"><Resend /><OtherEmail /></div> : <div className="s-link-line"><OtherEmail /></div>}
    </>
  );
}

// The phone and its 인증 button (D49). Until #155 the number cannot be typed and the button says so.
function PhoneRow() {
  const [shown, setShown] = useState(false);
  return (
    <>
      <div className="s-label">
        <span id="phone-label">휴대전화 번호</span>
        <div className="s-phone">
          <input className="s-input" type="tel" placeholder="010-0000-0000" aria-labelledby="phone-label" disabled />
          <button type="button" onClick={() => setShown(true)}>인증</button>
        </div>
      </div>
      {shown && <span role="status" className="s-status s-status-field">휴대전화 인증은 준비 중입니다.</span>}
    </>
  );
}

// The school, department and entry year picker (D36), also with #155.
function SchoolButton() {
  const [shown, setShown] = useState(false);
  return (
    <>
      <button type="button" className="s-gray" onClick={() => setShown(true)}>학교·학과·학번 선택</button>
      {shown && <span role="status" className="s-status s-status-field">학교 선택은 준비 중입니다.</span>}
    </>
  );
}
