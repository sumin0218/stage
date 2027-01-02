import Link from "next/link";
import type { ReactNode } from "react";
import type { Me } from "../../lib/api";
import { StudioBrand } from "./brand";
import { Icon } from "./icons";
import "./studio-head.css";

// The account picture in a round frame, or the first letter of the name without one. It opens 마이 (S083).
export function Face({ me, className }: { me: Me | undefined; className: string }) {
  const name = me?.account.name ?? "";
  return (
    <Link href="/me" className={className} aria-label={name ? `${name} · 마이` : "마이"}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
      {me?.account.photoUrl ? <img src={me.account.photoUrl} alt="" /> : <b aria-hidden="true">{name.slice(0, 1)}</b>}
    </Link>
  );
}

// The PC head of the signed-in studio (from 951px): the brand, search, 내 공연, 동아리, 알림 and the
// account. Search (#139) and notifications (#141) are not built yet, so they are drawn but say so.
export function StudioHead({ me, clubHref }: { me: Me | undefined; clubHref?: string }) {
  return (
    <header className="s-desk">
      <div className="s-desk-inner">
        <StudioBrand />
        <form className="s-desk-find" role="search" aria-label="스튜디오 검색" action="/">
          <input type="search" placeholder="내 공연, 동아리, 운영 메뉴 검색" aria-label="스튜디오 검색" disabled
            title="검색은 준비 중입니다" />
          <button type="button" aria-label="검색 (준비 중)" disabled><Icon name="search" size={21} stroke={2} /></button>
        </form>
        <nav className="s-desk-menu" aria-label="주요 메뉴">
          <Link href="/#my-shows"><Icon name="mic" size={18} />내 공연</Link>
          <Link href={clubHref ?? "/"}><Icon name="people" size={18} />동아리</Link>
          <span aria-disabled="true" title="알림은 준비 중입니다"><Icon name="bell" size={18} />알림</span>
          <Face me={me} className="s-desk-face" />
        </nav>
      </div>
    </header>
  );
}

// The page head under the PC head (STAGE-All-v6 deskLocal): back and the title, and at the right what the
// page puts there, such as the account picture on a phone.
export function LocalHead({ title, back, end }: { title: string; back: string; end?: ReactNode }) {
  return (
    <div className="s-local">
      <Link href={back} className="s-local-back" aria-label="뒤로"><Icon name="back" size={20} /></Link>
      <h1>{title}</h1>
      {end}
    </div>
  );
}
