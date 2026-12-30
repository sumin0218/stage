import { Brand, ConcertArt, Mascot, type MascotName } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import "./account-frame.css";

export function AccountFrame({ children }: { children: ReactNode }) {
  return (
    <main className="account-frame">
      <header className="account-header">
        <Link href="/" aria-label="STAGE STUDIO 홈"><span aria-hidden="true">‹</span><Brand app="studio" /></Link>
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
