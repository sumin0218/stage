"use client";

import { useState } from "react";

export function SocialChoices({ signup = false }: { signup?: boolean }) {
  const [notice, setNotice] = useState("");
  return (
    <>
      <section className="social-choices" aria-label="소셜 계정">
        {([["kakao", "카카오"], ["google", "Google"]] as const).map(([provider, name]) => (
          <button key={provider} type="button" className={provider}
            onClick={() => setNotice(`${name} 계정 연결을 준비하고 있어요. 이메일로 계속해 주세요.`)}>
            <img src={`/auth/${provider}.png`} width="20" height="20" alt="" />
            <span>{name}로 {signup ? "가입" : "로그인"}</span>
          </button>
        ))}
        {notice && <p role="status">{notice}</p>}
      </section>
      <div className="social-divider">또는 이메일로 계속</div>
    </>
  );
}
