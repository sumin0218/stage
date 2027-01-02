import { Logo } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { LocalHead } from "../ui/studio-head";
import "../ui/studio-head.css";
import "./admin.css";

// The STAGE ADMIN frame of the confirmed mockup (STAGE-All-v6 S183, S184, S208): from 951px the ADMIN
// head with the brand and its three menus, then the page head. On a phone the page head carries the
// ADMIN tag and STAGE ADMIN at the right. 공연장 관리 (#118) is not built yet, so it is drawn but says so.
export function AdminFrame({ title, back, children }: { title: string; back: string; children: ReactNode }) {
  return (
    <div className="s-app s-admin">
      <header className="s-desk">
        <div className="s-desk-inner">
          <Link href="/admin" className="s-brand a-brand" aria-label="STAGE ADMIN 홈">
            <Logo />
            <b className="s-tag" aria-hidden="true">ADMIN</b>
          </Link>
          <nav className="a-menu" aria-label="관리자 메뉴">
            <Link href="/admin">관리자 홈</Link>
            <Link href="/admin">동아리 신청</Link>
            <span aria-disabled="true" title="공연장 관리는 준비 중입니다">공연장 관리</span>
          </nav>
        </div>
      </header>
      <LocalHead
        title={title}
        back={back}
        end={
          <span className="a-local-end" aria-hidden="true">
            <b className="s-tag">ADMIN</b>
            <span className="a-mark">STAGE ADMIN</span>
          </span>
        }
      />
      <main>{children}</main>
    </div>
  );
}

// A row that opens another page: the name, a quiet second line and the chevron (S183).
export function AdminRow({ href, title, meta }: { href: string; title: string; meta: string }) {
  return (
    <Link href={href} className="a-row">
      <span>
        <b>{title}</b>
        <small>{meta}</small>
      </span>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Link>
  );
}
