"use client";

import { useState } from "react";

export function ProgramTools() {
  const [message, setMessage] = useState("");
  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage("공연 링크를 복사했어요.");
    } catch {
      setMessage("주소창의 공연 링크를 복사해 주세요.");
    }
  }
  return (
    <div className="program-tools">
      <button type="button" disabled aria-label="관심 공연 저장" title="계정 연결 준비 중">♡</button>
      <button type="button" aria-label="공연 공유" onClick={share}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3" /></svg>
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
