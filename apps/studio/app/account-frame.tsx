import { Brand, ConcertArt, Mascot, type MascotName } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import "./account-frame.css";

export function AccountFrame({ children, signup = false }: { children: ReactNode; signup?: boolean }) {
  return (
    <main className="account-frame">
      <header className="account-header">
        <div className="account-top-inner"><Link href="/" aria-label="STAGE STUDIO 홈"><span aria-hidden="true">‹</span><Brand app="studio" /></Link>
        <nav aria-label="계정 메뉴">
          {process.env.STAGE_LIVE_URL ? <a href={process.env.STAGE_LIVE_URL}>LIVE</a> : <span>LIVE</span>}
          <button type="button" disabled title="계정 연결 준비 중">마이</button>
          {signup && <Link href="/login">로그인</Link>}
        </nav></div>
      </header>
      <div className="account-columns">
        <ConcertArt />
        <div className="account-content">{children}</div>
      </div>
    </main>
  );
}

export function AccountIntro({ title, mascot, children }: { title: string; mascot: MascotName; children: ReactNode }) {
  return (
    <div className="account-intro">
      {mascot === "ticket" ? <img src="/auth/ticket.svg" width="92" height="92" alt="" /> : <Mascot name={mascot} />}
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}
