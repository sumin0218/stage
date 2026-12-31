import type { MascotName } from "@stage/ui";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { StudioBrand } from "./ui/brand";
import { Icon } from "./ui/icons";
import "./account-frame.css";

// The top of the pages before login (S076–S080). On a phone it is the back button and the brand, with
// 로그인 as a text link on the start page. From 951px it is the PC bar: the brand, LIVE and 로그인.
// login: "both" shows 로그인 at every width, "pc" only on the PC bar.
export function AccountHeader({ back, login }: { back?: string; login?: "both" | "pc" }) {
  const live = process.env.STAGE_LIVE_URL;
  return (
    <header className="s-head">
      <div className="s-head-inner">
        {back && (
          <Link href={back} className="s-head-back" aria-label="뒤로">
            <Icon name="back" size={20} />
          </Link>
        )}
        <StudioBrand />
        <nav className="s-head-menu" aria-label="주요 메뉴">
          {live && (
            <a href={live} className="s-head-live">
              <Icon name="ticket" size={18} />
              LIVE
            </a>
          )}
          {login && <Link href="/login" className={`s-head-login s-head-login-${login}`}>로그인</Link>}
        </nav>
      </div>
    </header>
  );
}

export function AccountFrame({ children, back = "/", login }: { children: ReactNode; back?: string; login?: "pc" }) {
  return (
    <div className="s-app">
      <AccountHeader back={back} login={login} />
      <main className="s-auth">{children}</main>
    </div>
  );
}

export function AccountIntro({ title, mascot, children }: { title: string; mascot: MascotName; children: ReactNode }) {
  return (
    <div className="s-intro">
      <Image src={`/auth/${mascot}.svg`} width={92} height={92} alt="" priority unoptimized />
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

const signupSteps = ["이메일", "인증 코드", "프로필"];

// Three steps as bars, the sign-up's unless others are given (the club application uses them too).
// Finished steps show a check, the current one its number.
export function AccountSteps({ current, names = signupSteps, label = "계정 만들기 단계" }: {
  current: number;
  names?: string[];
  label?: string;
}) {
  return (
    <ol className="s-steps" aria-label={label}>
      {names.map((name, index) => {
        const number = index + 1;
        const done = number < current;
        return (
          <li key={name} data-lit={number <= current} aria-current={number === current ? "step" : undefined}>
            <span aria-hidden="true">{done ? "✓" : number}</span>{" "}
            <span className="sr-only">{done ? `${number}단계, 마침: ` : `${number}단계: `}</span>
            {name}
          </li>
        );
      })}
    </ol>
  );
}
