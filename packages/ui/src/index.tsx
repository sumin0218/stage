/// <reference path="./assets.d.ts" />
import type { ReactNode } from "react";
import logo from "./assets/stage-logo.png";
import { Mascot, type MascotName } from "./mascots";

export { Mascot, type MascotName };

// The card colors of the design language (docs/design/README.md, 색). Black text stays above
// 4.5:1 on every one of them.
export type Tone = "yellow" | "pink" | "blue" | "red" | "green" | "purple";

const showTones: Tone[] = ["yellow", "purple", "blue", "green", "pink", "red"];
const scenes = ["day", "night", "dusk"] as const;
export type Scene = (typeof scenes)[number];

function hash(seed: string) {
  let value = 0;
  for (const char of seed) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

// A show keeps its card color and picture wherever it is listed, so both follow its id, not its
// place in a list.
export function showLook(seed: string): { tone: Tone; scene: Scene } {
  const value = hash(seed);
  return { tone: showTones[value % showTones.length], scene: scenes[Math.floor(value / showTones.length) % scenes.length] };
}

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

// The picture panel of a show card until shows have posters (UC-07).
export function ShowScene({ scene }: { scene: Scene }) {
  const mascot: MascotName = scene === "night" ? "speaker" : scene === "dusk" ? "ticket" : "mic";
  return (
    <div className={`show-scene scene-${scene}`} aria-hidden="true">
      {scene === "night" && <span className="scene-moon" />}
      <Mascot name={mascot} light={scene === "night"} className="scene-mascot" />
    </div>
  );
}

// The signed-out first screen of both apps.
export function StageCover({ studio, online, message, children }: {
  studio: boolean;
  online: boolean;
  message?: string;
  children?: ReactNode;
}) {
  return (
    <main className="shell">
      <Topbar brand={<span className="topbar-brand"><Brand app={studio ? "studio" : "live"} /></span>} />
      <div className="page page-narrow cover">
        <ColorCard
          tone={studio ? "yellow" : "pink"}
          title={studio ? "공연 스튜디오" : "다가오는 공연"}
          display
          foot={<><span>{studio ? "STAGE STUDIO" : "STAGE LIVE"}</span><span>01 / 02</span></>}
        >
          <p className="cover-message">
            {message ?? (studio ? "아직 등록한 공연이 없어요." : "아직 공개된 공연이 없어요.")}
          </p>
          <div className="cover-art" aria-hidden="true">
            <Mascot name={studio ? "mic" : "speaker"} sparkles={studio} />
            <Mascot name="ticket" sparkles={false} />
          </div>
        </ColorCard>
        {children}
        <p className="api-status" data-online={online}>{online ? "API 연결됨" : "API 연결 확인 필요"}</p>
      </div>
    </main>
  );
}
