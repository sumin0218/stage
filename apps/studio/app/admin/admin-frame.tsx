import { Logo, ShowScene, showLook } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { LocalHead } from "../ui/studio-head";
import "../ui/studio-head.css";
import "./admin.css";

// The STAGE ADMIN frame of the confirmed mockup (STAGE-All-v6 S179–S181, S183, S184, S208): from 951px
// the ADMIN head with the brand and its three menus, then the page head. On a phone the page head ends
// with STAGE ADMIN, after the ADMIN tag (S181, S183, S184), after a pill that says where the page stands
// (S179 관리자, S180 the application's state), or alone (S208). The pill stays on the PC; the tag and the
// mark do not, since the PC head carries ADMIN. 공연장 관리 (S185, #118) is not built yet, so its menu
// opens 학교 관리 (S183), which sits inside it (screens.md S208).
export function AdminFrame({ title, back, pill, tag = true, children }: {
  title: string;
  back: string;
  pill?: string;
  tag?: boolean;
  children: ReactNode;
}) {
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
            <Link href="/admin/club-applications">동아리 신청</Link>
            <Link href="/admin/schools">공연장 관리</Link>
          </nav>
        </div>
      </header>
      <LocalHead
        title={title}
        back={back}
        end={
          <span className="a-local-end">
            {pill ? <span className="a-pill">{pill}</span> : tag && <b className="s-tag a-phone-only" aria-hidden="true">ADMIN</b>}
            <span className="a-mark a-phone-only" aria-hidden="true">STAGE ADMIN</span>
          </span>
        }
      />
      <main>{children}</main>
    </div>
  );
}

export function Chevron() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The club card (S184, S181): a picture with the club on it. Clubs have no picture of their own, so it is
// the design language's picture for a card without one, chosen by seed (docs/design/README.md).
export function ClubCard({ seed, slug, name, line, flush }: {
  seed: string;
  slug: string;
  name: string;
  line: string;
  flush?: boolean;
}) {
  return (
    <div className={flush ? "a-club a-club-flush" : "a-club"}>
      <ShowScene scene={showLook(seed).scene} />
      <div className="a-club-text">
        <small className="email">/{slug}</small>
        <b>{name}</b>
        <span>{line}</span>
      </div>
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
      <Chevron />
    </Link>
  );
}
