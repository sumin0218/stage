/// <reference path="./assets.d.ts" />
import type { ReactNode } from "react";
import logo from "./assets/stage-logo.png";
import { Mascot, type MascotName } from "./mascots";
import type { Tone } from "./show-look";

export { Mascot, type MascotName };
export { ShowScene, showLook, type Scene, type Tone } from "./show-look";
export { ShowPageView, type ShowPageData } from "./show-page";
export { clubGenreNames, clubGenres, type ClubGenre } from "./club-genre";

// The logo drawn for the dark page: white letters with the yellow A.
export function Logo() {
  return <img className="logo" src={logo.src} width={118} height={30} alt="STAGE" />;
}

export function Brand({ app }: { app: "studio" | "live" }) {
  return (
    <>
      <Logo />
      <span className={`app-pill app-pill-${app}`}>{app === "studio" ? "STUDIO" : "LIVE"}</span>
    </>
  );
}

// The top of every page: the logo on the left and page actions on the right. brand is the logo, as
// a link home where there is one.
export function Topbar({ brand, children }: { brand: ReactNode; children?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        {brand}
        {children}
      </div>
    </header>
  );
}

type Heading = "h1" | "h2";

// The color card: one solid color with the title on top, then the text and the form. A mascot can
// sit on the top edge, half over the dark page, so it is drawn in its light variant. A foot line
// closes the card.
export function ColorCard({
  tone,
  title,
  as: Title = "h1",
  display = false,
  aside,
  mascot,
  foot,
  labelledBy,
  children,
}: {
  tone: Tone;
  title: ReactNode;
  as?: Heading;
  display?: boolean;
  aside?: ReactNode;
  mascot?: MascotName;
  foot?: ReactNode;
  labelledBy?: string;
  children?: ReactNode;
}) {
  return (
    <div className={mascot ? "card-stack has-mascot" : "card-stack"}>
      {mascot && <Mascot name={mascot} sparkles={false} light className="card-mascot" />}
      <section className={`color-card tone-${tone}`} aria-labelledby={labelledBy}>
        <div className="card-head">
          <Title id={labelledBy} className={display ? "display" : undefined}>{title}</Title>
          {aside}
        </div>
        <div className="card-body">
          {children}
          {foot && <div className="card-foot" aria-hidden="true">{foot}</div>}
        </div>
      </section>
    </div>
  );
}


export function ConcertArt() {
  return (
    <div className="concert-art" aria-hidden="true">
      <span>RAP IN　 /　 03.14 SUN</span>
      <strong>Spring<br />Frequency</strong>
      <p>랩인 봄 정기공연　·　학생회관 대강당</p>
    </div>
  );
}

export function StageCover({ studio, online, message, children }: {
  studio: boolean;
  online: boolean;
  message?: string;
  children?: ReactNode;
}) {
  return (
    <main className="shell">
      <Topbar brand={<span className="topbar-brand"><Brand app={studio ? "studio" : "live"} /></span>} />
      <div className={studio ? "page landing" : "page audience-empty"}>
        {studio && <ConcertArt />}
        <div>
          <p className="eyebrow">{studio ? "STAGE STUDIO" : "STAGE LIVE"}</p>
          {studio ? (
            <h1><span className="sr-only">공연 스튜디오 </span>우리 공연의 시작부터<br />마지막 입장까지<span>.</span></h1>
          ) : (
            <>
              <h1>다가오는 공연</h1>
              <div className="spot"><Mascot name="speaker" /></div>
              <h2>다음 무대를 준비 중이에요</h2>
            </>
          )}
          <p className="lead">{message ?? "아직 공개된 공연이 없어요."}</p>
          {children}
          <p className="api-status" data-online={online}>{online ? "API 연결됨" : "API 연결 확인 필요"}</p>
        </div>
      </div>
    </main>
  );
}
